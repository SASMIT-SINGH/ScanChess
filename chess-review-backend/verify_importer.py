"""Verification script for importer.py and /api/games/{platform}/{username} routes."""

import asyncio
import io
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from unittest.mock import AsyncMock, patch

import chess.pgn
import httpx
from fastapi import HTTPException

from importer import GameSummary, fetch_chesscom_games, fetch_lichess_games

BACKEND_DIR = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8020
BASE_HTTP = f"http://{HOST}:{PORT}"
ISO_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

REQUIRED_KEYS = {
    "id",
    "platform",
    "url",
    "white_username",
    "white_rating",
    "black_username",
    "black_rating",
    "result",
    "user_color",
    "user_outcome",
    "time_class",
    "time_control",
    "rated",
    "ended_at",
    "opening_name",
    "pgn",
}


async def test_mocked_edge_cases() -> None:
    # 1. Lichess NDJSON parsing + Anonymous fallback + draw + variant filter
    ndjson_body = "\n".join(
        [
            json.dumps(
                {
                    "id": "abc12345",
                    "variant": "chess960",
                    "speed": "blitz",
                    "rated": True,
                    "lastMoveAt": 1700000000000,
                    "players": {"white": {"user": {"name": "Alice"}}, "black": {"user": {"name": "Bob"}}},
                    "pgn": "1. e4 e5 *",
                }
            ),
            "",
            json.dumps(
                {
                    "id": "std99999",
                    "variant": "standard",
                    "speed": "rapid",
                    "rated": True,
                    "clock": {"initial": 600, "increment": 0},
                    "lastMoveAt": 1700000123000,
                    "players": {
                        "white": {"user": {"name": "TestUser", "id": "testuser"}, "rating": 1850},
                        "black": {"rating": 1820},
                    },
                    "opening": {"name": "Sicilian Defense"},
                    "pgn": '[Event "Rated Rapid game"]\n\n1. e4 c5 1/2-1/2',
                }
            ),
            "   ",
        ]
    )
    ok_resp = httpx.Response(200, text=ndjson_body)
    with patch("importer.httpx.AsyncClient.get", new=AsyncMock(return_value=ok_resp)):
        games = await fetch_lichess_games("TestUser", limit=5)
        assert len(games) == 1
        g = games[0]
        assert g.id == "std99999"
        assert g.platform == "lichess"
        assert g.url == "https://lichess.org/std99999"
        assert g.black_username == "Anonymous"
        assert g.user_color == "white"
        assert g.user_outcome == "draw"
        assert g.result == "1/2-1/2"
        assert g.time_class == "rapid"
        assert g.time_control == "600+0"
        assert ISO_UTC_RE.match(g.ended_at), f"Bad ISO timestamp: {g.ended_at}"
        assert g.opening_name == "Sicilian Defense"

    # 2. Lichess 429 error message
    rate_resp = httpx.Response(429)
    with patch("importer.httpx.AsyncClient.get", new=AsyncMock(return_value=rate_resp)):
        try:
            await fetch_lichess_games("TestUser", limit=5)
            raise AssertionError("Expected 429 HTTPException")
        except HTTPException as exc:
            assert exc.status_code == 429
            assert "1 minute" in exc.detail

    # 3. Chess.com 404 error
    not_found_resp = httpx.Response(404)
    with patch("importer.httpx.AsyncClient.get", new=AsyncMock(return_value=not_found_resp)):
        try:
            await fetch_chesscom_games("no_such_user_xyz", limit=5)
            raise AssertionError("Expected 404 HTTPException")
        except HTTPException as exc:
            assert exc.status_code == 404

    # 4. Upstream timeout -> 502
    with patch("importer.httpx.AsyncClient.get", new=AsyncMock(side_effect=httpx.ReadTimeout("timeout"))):
        try:
            await fetch_lichess_games("TestUser", limit=5)
            raise AssertionError("Expected 502 HTTPException")
        except HTTPException as exc:
            assert exc.status_code == 502

    print("[OK] Mocked Lichess NDJSON + 404/429/502 error handling passed")


def test_live_routes() -> None:
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--host", HOST, "--port", str(PORT)],
        cwd=str(BACKEND_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        with httpx.Client(timeout=30.0) as client:
            for _ in range(40):
                try:
                    r = client.get(f"{BASE_HTTP}/api/health")
                    if r.status_code == 200:
                        break
                except Exception:
                    time.sleep(0.2)
            else:
                raise RuntimeError("Server failed to start")

            resp = client.get(f"{BASE_HTTP}/api/games/chesscom/SASMIT_SINGH?limit=10")
            assert resp.status_code == 200, f"Unexpected {resp.status_code}: {resp.text}"
            games = resp.json()
            assert isinstance(games, list) and 1 <= len(games) <= 10, f"Unexpected count: {len(games)}"

            prev_ended_at: str | None = None
            for idx, item in enumerate(games):
                missing = REQUIRED_KEYS - set(item.keys())
                assert not missing, f"Game {idx} missing keys: {missing}"
                assert item["platform"] == "chesscom"
                assert item["user_color"] in ("white", "black")
                assert item["user_outcome"] in ("win", "draw", "loss")
                assert ISO_UTC_RE.match(item["ended_at"]), f"Invalid ended_at: {item['ended_at']}"
                if prev_ended_at is not None:
                    assert prev_ended_at >= item["ended_at"], "Games not sorted newest-first"
                prev_ended_at = item["ended_at"]

                parsed = chess.pgn.read_game(io.StringIO(item["pgn"]))
                assert parsed is not None, f"Game {idx} failed PGN parse"
                # Validate Pydantic schema strictly
                GameSummary(**item)

            print(
                f"[OK] GET /api/games/chesscom/SASMIT_SINGH?limit=10 returned {len(games)} valid games; "
                f"newest={games[0]['ended_at']} ({games[0]['white_username']} vs {games[0]['black_username']}, "
                f"outcome={games[0]['user_outcome']}, opening={games[0]['opening_name']})"
            )

            not_found = client.get(f"{BASE_HTTP}/api/games/chesscom/this_user_definitely_does_not_exist_99887766?limit=5")
            assert not_found.status_code == 404, f"Expected 404, got {not_found.status_code}"
            print("[OK] Live Chess.com unknown user returned HTTP 404")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    asyncio.run(test_mocked_edge_cases())
    test_live_routes()
