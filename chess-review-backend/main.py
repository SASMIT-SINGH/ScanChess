import asyncio
import time
from contextlib import asynccontextmanager
from typing import Any

import chess
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.websockets import WebSocketState

from analyzer import (
    ALLOWED_ORIGINS,
    BOOK_PREFIXES,
    DEFAULT_FEN_MAX_SEC,
    OpeningTracker,
    analyze_fen_position,
    analyze_position_shared,
    classify_move,
    close_shared_engine,
    compute_clamped_cp_loss,
    compute_elo_summary_from_acpl,
    compute_game_accuracy,
    detect_sacrifice,
    empty_classification_counts,
    engine_exists,
    make_book_lines,
    make_terminal_lines,
    parse_pgn_moves,
    resolve_review_params,
    shift_forced_lines,
)
from importer import GameSummary, fetch_chesscom_games, fetch_lichess_games


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        yield
    finally:
        await asyncio.to_thread(close_shared_engine)


app = FastAPI(title="Chess Review Backend", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials="*" not in ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


class FenAnalysisRequest(BaseModel):
    fen: str
    depth: int = Field(default=14)
    multipv: int = Field(default=3)
    max_sec_per_ply: float | None = Field(default=DEFAULT_FEN_MAX_SEC)


def _clamp_depth(value: Any) -> int:
    try:
        return max(1, min(int(value), 20))
    except (TypeError, ValueError):
        return 14


def _clamp_multipv(value: Any, default: int = 1) -> int:
    if value is None:
        return default
    try:
        return max(1, min(int(value), 5))
    except (TypeError, ValueError):
        return default


@app.get("/api/health")
async def health_check() -> dict[str, Any]:
    return {"status": "ok", "engine_found": engine_exists()}


@app.get("/api/games/chesscom/{username}", response_model=list[GameSummary])
async def get_chesscom_games(
    username: str,
    limit: int = Query(default=20, ge=1, le=100),
) -> list[GameSummary]:
    return await fetch_chesscom_games(username=username, limit=limit)


@app.get("/api/games/lichess/{username}", response_model=list[GameSummary])
async def get_lichess_games(
    username: str,
    limit: int = Query(default=20, ge=1, le=100),
) -> list[GameSummary]:
    return await fetch_lichess_games(username=username, limit=limit)


@app.post("/api/analyze/fen")
async def analyze_fen(payload: FenAnalysisRequest) -> dict[str, Any]:
    try:
        chess.Board(payload.fen)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid FEN: {exc}") from exc

    if not engine_exists():
        raise HTTPException(status_code=503, detail="Stockfish engine not found")

    depth = _clamp_depth(payload.depth)
    multipv = _clamp_multipv(payload.multipv, default=3)
    max_sec = (
        max(0.05, min(float(payload.max_sec_per_ply), 10.0))
        if payload.max_sec_per_ply is not None
        else None
    )
    return await asyncio.to_thread(analyze_fen_position, payload.fen, depth, multipv, max_sec)


@app.websocket("/ws/analyze")
async def websocket_analyze(websocket: WebSocket) -> None:
    await websocket.accept()
    request_id: Any = None
    try:
        data = await websocket.receive_json()
        request_id = data.get("request_id")
        pgn_text = data.get("pgn", "")
        mode, depth, max_sec_per_ply = resolve_review_params(
            data.get("mode"),
            data.get("depth"),
            data.get("max_sec_per_ply"),
        )
        multipv = _clamp_multipv(data.get("multipv"), default=1)

        if not engine_exists():
            raise FileNotFoundError("Stockfish engine not found")

        game, moves = parse_pgn_moves(pgn_text)
        total_plies = len(moves)
        game_token = object()

        await websocket.send_json(
            {
                "type": "started",
                "request_id": request_id,
                "total_plies": total_plies,
                "headers": dict(game.headers),
                "mode": mode,
                "depth": depth,
                "max_sec_per_ply": max_sec_per_ply,
            }
        )

        board = game.board()
        is_standard_start = board.fen() == chess.STARTING_FEN
        opening_tracker = OpeningTracker(is_standard_start=is_standard_start)

        game_t0 = time.perf_counter()
        # Skip initial position search when multipv=1 and move 1 is in opening book.
        first_move_is_book = is_standard_start and moves[0].uci() in BOOK_PREFIXES
        if board.legal_moves.count() == 0:
            prev_lines = make_terminal_lines(board)
            prev_searched = True
        elif multipv == 1 and first_move_is_book:
            prev_lines = make_book_lines()
            prev_searched = False
        else:
            prev_lines = await asyncio.to_thread(
                analyze_position_shared,
                board.copy(stack=False),
                depth,
                multipv,
                0,
                max_sec_per_ply,
                game_token,
            )
            prev_searched = True
        if websocket.client_state != WebSocketState.CONNECTED:
            return

        await websocket.send_json(
            {
                "type": "ply",
                "request_id": request_id,
                "ply": 0,
                "total_plies": total_plies,
                "fen": board.fen(),
                "eval": prev_lines[0]["eval"],
                "cp": prev_lines[0]["cp"],
                "win_pct": prev_lines[0]["win_pct"],
                "top_lines": prev_lines,
                "opening_name": None,
            }
        )

        win_pct_history: list[float] = [prev_lines[0]["win_pct"]]
        white_indices: list[int] = []
        white_accuracies: list[float] = []
        white_cp_losses: list[int] = []
        white_counts = empty_classification_counts()

        black_indices: list[int] = []
        black_accuracies: list[float] = []
        black_cp_losses: list[int] = []
        black_counts = empty_classification_counts()

        prev_ply_win_pct_loss = 0.0

        for idx, move in enumerate(moves, start=1):
            if websocket.client_state != WebSocketState.CONNECTED:
                return

            board_before = board.copy(stack=False)
            turn = "white" if board.turn == chess.WHITE else "black"
            san = board.san(move)
            uci = move.uci()
            from_square = chess.square_name(move.from_square)
            to_square = chess.square_name(move.to_square)
            moved_piece = board.piece_at(move.from_square)
            piece_moved = chess.piece_name(moved_piece.piece_type) if moved_piece else None
            is_capture = board.is_capture(move)
            is_castle = board.is_castling(move)
            legal_move_count = board.legal_moves.count()

            board.push(move)
            is_check = board.is_check()
            is_sacrifice = detect_sacrifice(board_before, move, board)
            is_book, opening_name = opening_tracker.step(idx, uci)

            if is_book and board.legal_moves.count() > 0:
                curr_lines = make_book_lines(prev_lines)
                curr_searched = False
            else:
                if not prev_searched:
                    # Run a fixed fast pass on the exit-from-book position once before scoring the move.
                    fast_depth = min(depth, 12)
                    fast_time = min(max_sec_per_ply, 0.12)
                    prev_lines = await asyncio.to_thread(
                        analyze_position_shared,
                        board_before,
                        fast_depth,
                        multipv,
                        idx - 1,
                        fast_time,
                        game_token,
                    )
                    if websocket.client_state != WebSocketState.CONNECTED:
                        return
                    prev_searched = True

                if board.legal_moves.count() == 0:
                    curr_lines = make_terminal_lines(board)
                    curr_searched = True
                elif legal_move_count == 1 and prev_searched:
                    shifted = shift_forced_lines(prev_lines, uci, board)
                    if shifted is not None:
                        curr_lines = shifted
                        curr_searched = True
                    else:
                        curr_lines = await asyncio.to_thread(
                            analyze_position_shared,
                            board.copy(stack=False),
                            depth,
                            multipv,
                            idx,
                            max_sec_per_ply,
                            game_token,
                        )
                        curr_searched = True
                else:
                    curr_lines = await asyncio.to_thread(
                        analyze_position_shared,
                        board.copy(stack=False),
                        depth,
                        multipv,
                        idx,
                        max_sec_per_ply,
                        game_token,
                    )
                    curr_searched = True

            if websocket.client_state != WebSocketState.CONNECTED:
                return

            classification, win_pct_loss, move_accuracy = classify_move(
                turn=turn,
                move_uci=uci,
                legal_move_count=legal_move_count,
                is_book=is_book,
                is_sacrifice=is_sacrifice,
                prev_lines=prev_lines,
                curr_lines=curr_lines,
                prev_ply_win_pct_loss=prev_ply_win_pct_loss,
            )

            cp_loss = compute_clamped_cp_loss(prev_lines[0], curr_lines[0], turn)
            is_acpl_eligible = classification not in ("book", "forced")

            win_pct_history.append(curr_lines[0]["win_pct"])
            if turn == "white":
                white_indices.append(idx)
                white_accuracies.append(move_accuracy)
                white_counts[classification] += 1
                if is_acpl_eligible:
                    white_cp_losses.append(cp_loss)
            else:
                black_indices.append(idx)
                black_accuracies.append(move_accuracy)
                black_counts[classification] += 1
                if is_acpl_eligible:
                    black_cp_losses.append(cp_loss)

            prev_ply_win_pct_loss = win_pct_loss
            prev_primary = prev_lines[0]
            curr_primary = curr_lines[0]

            await websocket.send_json(
                {
                    "type": "ply",
                    "request_id": request_id,
                    "ply": idx,
                    "total_plies": total_plies,
                    "turn": turn,
                    "move_san": san,
                    "move_uci": uci,
                    "from_square": from_square,
                    "to_square": to_square,
                    "fen": board.fen(),
                    "piece_moved": piece_moved,
                    "is_capture": is_capture,
                    "is_check": is_check,
                    "is_castle": is_castle,
                    "is_sacrifice": is_sacrifice,
                    "classification": classification,
                    "win_pct_loss": win_pct_loss,
                    "move_accuracy": move_accuracy,
                    "eval": curr_primary["eval"],
                    "cp": curr_primary["cp"],
                    "win_pct": curr_primary["win_pct"],
                    "best_move_before_uci": prev_primary.get("best_move_uci"),
                    "best_move_before_san": prev_primary.get("best_move_san"),
                    "best_line_before_uci": prev_primary.get("pv_uci", []),
                    "best_line_before_san": prev_primary.get("pv_san", []),
                    "top_lines": curr_lines,
                    "opening_name": opening_name,
                }
            )

            prev_lines = curr_lines
            prev_searched = curr_searched

        total_elapsed_s = time.perf_counter() - game_t0
        print(
            f"[TIMING] Total game analysis: {total_elapsed_s:.3f}s "
            f"({total_plies} plies, mode={mode}, depth={depth}, max_sec={max_sec_per_ply}, multipv={multipv})"
        )

        if websocket.client_state != WebSocketState.CONNECTED:
            return

        white_accuracy = compute_game_accuracy(win_pct_history, white_indices, white_accuracies)
        black_accuracy = compute_game_accuracy(win_pct_history, black_indices, black_accuracies)

        white_elo_info = compute_elo_summary_from_acpl(
            white_cp_losses,
            game.headers.get("WhiteElo"),
            game.headers.get("BlackElo"),
        )
        black_elo_info = compute_elo_summary_from_acpl(
            black_cp_losses,
            game.headers.get("BlackElo"),
            game.headers.get("WhiteElo"),
        )

        await websocket.send_json(
            {
                "type": "summary",
                "request_id": request_id,
                "white": {
                    "accuracy": white_accuracy,
                    **white_elo_info,
                    "counts": white_counts,
                },
                "black": {
                    "accuracy": black_accuracy,
                    **black_elo_info,
                    "counts": black_counts,
                },
                "opening_name": opening_tracker.opening_name,
            }
        )

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        if websocket.client_state == WebSocketState.CONNECTED:
            try:
                await websocket.send_json(
                    {
                        "type": "error",
                        "request_id": request_id,
                        "message": str(exc),
                    }
                )
            except (WebSocketDisconnect, RuntimeError):
                pass
