import io
import json
from datetime import datetime, timezone
from typing import Literal

import chess.pgn
import httpx
from fastapi import HTTPException
from pydantic import BaseModel

CHESSCOM_USER_AGENT = "ChessReview/1.0 (username: SASMIT_SINGH)"
LICHESS_USER_AGENT = "ChessReview/1.0"
REQUEST_TIMEOUT = httpx.Timeout(20.0, connect=10.0)

CHESSCOM_DRAW_RESULTS = {
    "agreed",
    "repetition",
    "stalemate",
    "insufficient",
    "50move",
    "timevsinsufficient",
}


class GameSummary(BaseModel):
    id: str
    platform: Literal["chesscom", "lichess"]
    url: str
    white_username: str
    white_rating: int | None
    black_username: str
    black_rating: int | None
    result: str
    user_color: Literal["white", "black"]
    user_outcome: Literal["win", "draw", "loss"]
    time_class: str
    time_control: str
    rated: bool
    ended_at: str
    opening_name: str | None
    pgn: str


def _unix_seconds_to_iso_utc(ts: int | float) -> str:
    return datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _unix_millis_to_iso_utc(ts_ms: int | float) -> str:
    return datetime.fromtimestamp(float(ts_ms) / 1000.0, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _extract_chesscom_opening(pgn_text: str) -> str | None:
    try:
        headers = chess.pgn.read_headers(io.StringIO(pgn_text))
    except Exception:
        return None
    if not headers:
        return None

    opening = headers.get("Opening")
    if opening and opening != "?":
        return opening

    eco_url = headers.get("ECOUrl")
    if eco_url and "/openings/" in eco_url:
        slug = eco_url.split("/openings/", 1)[1].split("?", 1)[0].strip("/")
        if slug:
            return slug.replace("-", " ")
    return None


def _map_chesscom_outcome(result_str: str) -> Literal["win", "draw", "loss"]:
    normalized = result_str.strip().lower()
    if normalized == "win":
        return "win"
    if normalized in CHESSCOM_DRAW_RESULTS:
        return "draw"
    return "loss"


def _derive_chesscom_pgn_result(white_result: str, black_result: str) -> str:
    if white_result == "win":
        return "1-0"
    if black_result == "win":
        return "0-1"
    if white_result in CHESSCOM_DRAW_RESULTS or black_result in CHESSCOM_DRAW_RESULTS:
        return "1/2-1/2"
    return "*"


def _raise_for_upstream_status(resp: httpx.Response, platform: str, username: str) -> None:
    if resp.status_code == 404:
        raise HTTPException(status_code=404, detail=f"{platform} user '{username}' not found")
    if resp.status_code == 429:
        if platform == "Lichess":
            raise HTTPException(
                status_code=429,
                detail="Rate limited by Lichess API. Please wait 1 minute before retrying.",
            )
        raise HTTPException(
            status_code=429,
            detail="Rate limited by Chess.com API. Please wait a moment before retrying.",
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail=f"{platform} API returned HTTP {resp.status_code}",
        )


async def fetch_chesscom_games(username: str, limit: int = 20) -> list[GameSummary]:
    """Fetch up to `limit` recent standard chess games for a Chess.com username."""
    clean_user = username.strip().lower()
    if not clean_user:
        raise HTTPException(status_code=400, detail="Username cannot be empty")

    headers = {"User-Agent": CHESSCOM_USER_AGENT, "Accept": "application/json"}
    archives_url = f"https://api.chess.com/pub/player/{clean_user}/games/archives"

    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT, headers=headers, follow_redirects=True) as client:
            archives_resp = await client.get(archives_url)
            _raise_for_upstream_status(archives_resp, "Chess.com", username)
            archives: list[str] = archives_resp.json().get("archives", [])

            collected: list[tuple[int, GameSummary]] = []
            # Iterate backwards from newest monthly archive, strictly serially.
            for archive_url in reversed(archives):
                if len(collected) >= limit:
                    break
                month_resp = await client.get(archive_url)
                _raise_for_upstream_status(month_resp, "Chess.com", username)
                raw_games: list[dict] = month_resp.json().get("games", [])

                for game in reversed(raw_games):
                    if game.get("rules") != "chess":
                        continue
                    pgn = (game.get("pgn") or "").strip()
                    if not pgn:
                        continue

                    white_info = game.get("white") or {}
                    black_info = game.get("black") or {}
                    white_user = str(white_info.get("username") or "Unknown")
                    black_user = str(black_info.get("username") or "Unknown")
                    white_res = str(white_info.get("result") or "")
                    black_res = str(black_info.get("result") or "")

                    if white_user.lower() == clean_user:
                        user_color: Literal["white", "black"] = "white"
                        user_outcome = _map_chesscom_outcome(white_res)
                    else:
                        user_color = "black"
                        user_outcome = _map_chesscom_outcome(black_res)

                    end_time = int(game.get("end_time") or 0)
                    url = str(game.get("url") or "")
                    game_id = str(game.get("uuid") or url.rstrip("/").split("/")[-1])

                    summary = GameSummary(
                        id=game_id,
                        platform="chesscom",
                        url=url,
                        white_username=white_user,
                        white_rating=white_info.get("rating"),
                        black_username=black_user,
                        black_rating=black_info.get("rating"),
                        result=_derive_chesscom_pgn_result(white_res, black_res),
                        user_color=user_color,
                        user_outcome=user_outcome,
                        time_class=str(game.get("time_class") or "unknown"),
                        time_control=str(game.get("time_control") or ""),
                        rated=bool(game.get("rated", False)),
                        ended_at=_unix_seconds_to_iso_utc(end_time),
                        opening_name=_extract_chesscom_opening(pgn),
                        pgn=pgn,
                    )
                    collected.append((end_time, summary))
    except HTTPException:
        raise
    except (httpx.TimeoutException, httpx.RequestError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Chess.com upstream error: {exc}") from exc

    collected.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in collected[:limit]]


def _format_lichess_time_control(game: dict) -> str:
    clock = game.get("clock")
    if isinstance(clock, dict) and "initial" in clock and "increment" in clock:
        return f"{clock['initial']}+{clock['increment']}"
    if "daysPerTurn" in game:
        return f"{game['daysPerTurn']}d"
    return ""


async def fetch_lichess_games(username: str, limit: int = 20) -> list[GameSummary]:
    """Fetch up to `limit` recent standard chess games for a Lichess username."""
    clean_user = username.strip()
    if not clean_user:
        raise HTTPException(status_code=400, detail="Username cannot be empty")
    lower_user = clean_user.lower()

    url = f"https://lichess.org/api/games/user/{clean_user}"
    params = {
        "max": str(limit),
        "pgnInJson": "true",
        "opening": "true",
    }
    headers = {
        "Accept": "application/x-ndjson",
        "User-Agent": LICHESS_USER_AGENT,
    }

    summaries: list[GameSummary] = []
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(url, params=params, headers=headers)
            _raise_for_upstream_status(resp, "Lichess", username)

            for raw_line in resp.text.splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                game = json.loads(line)
                if game.get("variant") != "standard":
                    continue
                pgn = (game.get("pgn") or "").strip()
                if not pgn:
                    continue

                game_id = str(game.get("id") or "")
                players = game.get("players") or {}
                w_player = players.get("white") or {}
                b_player = players.get("black") or {}

                w_user_obj = w_player.get("user") or {}
                b_user_obj = b_player.get("user") or {}
                white_username = str(w_user_obj.get("name") or "Anonymous")
                black_username = str(b_user_obj.get("name") or "Anonymous")

                w_id = str(w_user_obj.get("id") or white_username).lower()
                b_id = str(b_user_obj.get("id") or black_username).lower()
                if w_id == lower_user or white_username.lower() == lower_user:
                    user_color: Literal["white", "black"] = "white"
                elif b_id == lower_user or black_username.lower() == lower_user:
                    user_color = "black"
                else:
                    user_color = "white"

                winner = game.get("winner")
                if winner == "white":
                    result = "1-0"
                elif winner == "black":
                    result = "0-1"
                else:
                    result = "1/2-1/2"

                if winner is None:
                    user_outcome: Literal["win", "draw", "loss"] = "draw"
                elif winner == user_color:
                    user_outcome = "win"
                else:
                    user_outcome = "loss"

                ended_ms = game.get("lastMoveAt") or game.get("createdAt") or 0
                opening_obj = game.get("opening") or {}

                summaries.append(
                    GameSummary(
                        id=game_id,
                        platform="lichess",
                        url=f"https://lichess.org/{game_id}",
                        white_username=white_username,
                        white_rating=w_player.get("rating"),
                        black_username=black_username,
                        black_rating=b_player.get("rating"),
                        result=result,
                        user_color=user_color,
                        user_outcome=user_outcome,
                        time_class=str(game.get("speed") or "unknown"),
                        time_control=_format_lichess_time_control(game),
                        rated=bool(game.get("rated", False)),
                        ended_at=_unix_millis_to_iso_utc(ended_ms),
                        opening_name=opening_obj.get("name"),
                        pgn=pgn,
                    )
                )
    except HTTPException:
        raise
    except (httpx.TimeoutException, httpx.RequestError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Lichess upstream error: {exc}") from exc

    return summaries
