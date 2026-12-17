"""Verification script for chess-review-backend endpoints and analyzer logic."""

import asyncio
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import chess
import websockets

from analyzer import CLASSIFICATION_LABELS, classify_move, detect_sacrifice

BACKEND_DIR = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8019
BASE_HTTP = f"http://{HOST}:{PORT}"
BASE_WS = f"ws://{HOST}:{PORT}"


def test_unit_helpers() -> None:
    # 1. Sacrifice detection: Greek Gift Bxh7+ (White Bishop takes h7 pawn defended by King)
    b_before = chess.Board("rnbq1rk1/pppp1ppp/4pn2/8/1bBP4/2N1PN2/PPP2PPP/R1BQK2R w KQ - 0 6")
    # Put Black's g8 king & h7 pawn cleanly without Nf6 defending h7
    b_before = chess.Board("rnbq1rk1/pppp1ppp/4p3/8/1bBP4/2N1PN2/PPP2PPP/R1BQK2R w KQ - 0 6")
    sac_move = chess.Move.from_uci("c4h7")
    b_after = b_before.copy()
    b_after.push(sac_move)
    assert detect_sacrifice(b_before, sac_move, b_after) is True, "Expected Bxh7+ to be a sacrifice"

    # 2. Equal trade: Bxf6 taking Knight defended by g7 pawn
    b_trade = chess.Board("r1bqkb1r/pppp1ppp/2n2n2/4p1B1/4P3/2N2N2/PPPP1PPP/R2QKB1R w KQkq - 4 4")
    trade_move = chess.Move.from_uci("g5f6")
    b_trade_after = b_trade.copy()
    b_trade_after.push(trade_move)
    assert detect_sacrifice(b_trade, trade_move, b_trade_after) is False, "Equal trade is not a sacrifice"

    # 3. Classification unit checks: brilliant, great, miss, forced
    cls_brilliant, _, _ = classify_move(
        turn="white",
        move_uci="c4h7",
        legal_move_count=30,
        is_book=False,
        is_sacrifice=True,
        prev_lines=[{"win_pct": 55.0, "cp": 50, "eval": "+0.50", "best_move_uci": "c4h7"}],
        curr_lines=[{"win_pct": 54.5, "cp": 45, "eval": "+0.45", "best_move_uci": "g8h7"}],
        prev_ply_win_pct_loss=0.0,
    )
    assert cls_brilliant == "brilliant", f"Expected brilliant, got {cls_brilliant}"

    cls_great, _, _ = classify_move(
        turn="white",
        move_uci="e4e5",
        legal_move_count=25,
        is_book=False,
        is_sacrifice=False,
        prev_lines=[
            {"win_pct": 78.0, "cp": 250, "eval": "+2.50", "best_move_uci": "e4e5"},
            {"win_pct": 52.0, "cp": 15, "eval": "+0.15", "best_move_uci": "d2d3"},
        ],
        curr_lines=[{"win_pct": 78.0, "cp": 250, "eval": "+2.50", "best_move_uci": "d7d6"}],
        prev_ply_win_pct_loss=0.0,
    )
    assert cls_great == "great", f"Expected great, got {cls_great}"

    cls_miss, _, _ = classify_move(
        turn="white",
        move_uci="a2a3",
        legal_move_count=25,
        is_book=False,
        is_sacrifice=False,
        prev_lines=[{"win_pct": 85.0, "cp": 400, "eval": "+4.00", "best_move_uci": "d1h5"}],
        curr_lines=[{"win_pct": 52.0, "cp": 15, "eval": "+0.15", "best_move_uci": "g8f6"}],
        prev_ply_win_pct_loss=25.0,
    )
    assert cls_miss == "miss", f"Expected miss, got {cls_miss}"

    cls_forced, _, acc_forced = classify_move(
        turn="black",
        move_uci="e8d7",
        legal_move_count=1,
        is_book=False,
        is_sacrifice=False,
        prev_lines=[{"win_pct": 90.0, "cp": 600, "eval": "+6.00", "best_move_uci": "e8d7"}],
        curr_lines=[{"win_pct": 90.0, "cp": 600, "eval": "+6.00", "best_move_uci": "d1d7"}],
        prev_ply_win_pct_loss=0.0,
    )
    assert cls_forced == "forced" and acc_forced == 100.0
    print("[OK] Unit checks passed (sacrifice, brilliant, great, miss, forced)")


def http_json(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(f"{BASE_HTTP}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


async def test_ws_scholars_mate() -> None:
    pgn = """[Event "Scholar's Mate Test"]
[White "Player 1"]
[Black "Player 2"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0
"""
    req_id = "test-scholars-mate-1"
    async with websockets.connect(f"{BASE_WS}/ws/analyze") as ws:
        await ws.send(json.dumps({"pgn": pgn, "depth": 10, "multipv": 3, "request_id": req_id}))

        messages: list[dict] = []
        while True:
            raw = await ws.recv()
            msg = json.loads(raw)
            messages.append(msg)
            if msg["type"] in ("summary", "error"):
                break

    assert messages[0]["type"] == "started", f"Expected started, got {messages[0]}"
    assert messages[0]["request_id"] == req_id
    assert messages[0]["total_plies"] == 7
    assert messages[0]["headers"]["Event"] == "Scholar's Mate Test"

    ply0 = messages[1]
    assert ply0["type"] == "ply" and ply0["ply"] == 0
    assert "top_lines" in ply0 and len(ply0["top_lines"]) == 3

    plies = [m for m in messages if m["type"] == "ply" and m["ply"] > 0]
    assert len(plies) == 7

    required_ply_keys = {
        "type",
        "request_id",
        "ply",
        "total_plies",
        "turn",
        "move_san",
        "move_uci",
        "from_square",
        "to_square",
        "fen",
        "piece_moved",
        "is_capture",
        "is_check",
        "is_castle",
        "is_sacrifice",
        "classification",
        "win_pct_loss",
        "move_accuracy",
        "eval",
        "cp",
        "win_pct",
        "best_move_before_uci",
        "best_move_before_san",
        "best_line_before_uci",
        "best_line_before_san",
        "top_lines",
        "opening_name",
    }
    for p in plies:
        missing = required_ply_keys - set(p.keys())
        assert not missing, f"Ply {p['ply']} missing keys: {missing}"
        assert p["classification"] in CLASSIFICATION_LABELS

    final_ply = plies[-1]
    assert final_ply["move_san"] == "Qxf7#"
    assert final_ply["is_capture"] is True
    assert final_ply["is_check"] is True
    assert final_ply["eval"] == "M0"
    assert final_ply["cp"] == 10000

    summary = messages[-1]
    assert summary["type"] == "summary"
    assert summary["request_id"] == req_id
    for side in ("white", "black"):
        for field in (
            "accuracy",
            "acpl",
            "estimated_elo",
            "engine_only_elo",
            "elo_source",
            "analyzed_move_count",
            "counts",
        ):
            assert field in summary[side], f"Missing {side}.{field}"
        assert set(summary[side]["counts"].keys()) == set(CLASSIFICATION_LABELS)
        # Scholar's Mate has only 4 white plies and 3 black plies (< 5 eligible moves)
        assert summary[side]["estimated_elo"] is None
        assert summary[side]["elo_source"] == "insufficient_moves"

    print(
        f"[OK] WebSocket /ws/analyze Scholar's Mate passed: 7 plies streamed, "
        f"White acc={summary['white']['accuracy']} (elo_source={summary['white']['elo_source']}), "
        f"Black acc={summary['black']['accuracy']} (elo_source={summary['black']['elo_source']}), "
        f"Opening={summary['opening_name']}"
    )


async def run_ws_pgn(pgn: str, request_id: str, depth: int = 12) -> dict:
    async with websockets.connect(f"{BASE_WS}/ws/analyze") as ws:
        await ws.send(json.dumps({"pgn": pgn, "depth": depth, "multipv": 3, "request_id": request_id}))
        while True:
            msg = json.loads(await ws.recv())
            if msg["type"] == "summary":
                return msg
            if msg["type"] == "error":
                raise RuntimeError(f"WS error: {msg['message']}")


async def test_contrasting_elo_games() -> None:
    opera_pgn = """[Event "Paris Opera"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[WhiteElo "2690"]
[BlackElo "2000"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0
"""
    # White hangs the Queen on move 4 (4. Qxe5+ Nxe5) and continues into a lost middlegame
    blunder_pgn = """[Event "Blunder Heavy Game"]
[White "Blunderer"]
[Black "Solid"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxe5+ Nxe5 5. Bb3 d5 6. exd5 Nxd5 7. d4 Nc6 8. Nf3 Bg4 9. O-O Bxf3 10. gxf3 Nxd4 11. c3 Nxf3+ 12. Kg2 Nh4+ 13. Kg3 Nf5+ 14. Kg2 Bd6 0-1
"""

    opera_summary = await run_ws_pgn(opera_pgn, "contrast-opera", depth=12)
    blunder_summary = await run_ws_pgn(blunder_pgn, "contrast-blunder", depth=12)

    print(
        "[INFO] Opera Game -> "
        f"white.acpl={opera_summary['white']['acpl']}, white.engine_only_elo={opera_summary['white']['engine_only_elo']}, "
        f"white.estimated_elo={opera_summary['white']['estimated_elo']} ({opera_summary['white']['elo_source']}); "
        f"black.acpl={opera_summary['black']['acpl']}, black.engine_only_elo={opera_summary['black']['engine_only_elo']}, "
        f"black.estimated_elo={opera_summary['black']['estimated_elo']} ({opera_summary['black']['elo_source']})"
    )
    print(
        "[INFO] Blunder Game -> "
        f"white.acpl={blunder_summary['white']['acpl']}, white.engine_only_elo={blunder_summary['white']['engine_only_elo']}, "
        f"white.estimated_elo={blunder_summary['white']['estimated_elo']} ({blunder_summary['white']['elo_source']}); "
        f"black.acpl={blunder_summary['black']['acpl']}, black.engine_only_elo={blunder_summary['black']['engine_only_elo']}, "
        f"black.estimated_elo={blunder_summary['black']['estimated_elo']} ({blunder_summary['black']['elo_source']})"
    )

    assert opera_summary["white"]["elo_source"] == "stockfish_anchored"
    assert blunder_summary["white"]["elo_source"] == "stockfish_acpl_only"
    assert blunder_summary["white"]["acpl"] > opera_summary["white"]["acpl"]
    assert blunder_summary["white"]["engine_only_elo"] < opera_summary["white"]["engine_only_elo"]
    assert blunder_summary["white"]["estimated_elo"] < opera_summary["white"]["estimated_elo"]
    assert blunder_summary["white"]["acpl"] > blunder_summary["black"]["acpl"]
    assert blunder_summary["white"]["estimated_elo"] < blunder_summary["black"]["estimated_elo"]
    print("[OK] Contrasting PGN ACPL & Elo verification passed")


async def test_ws_fast_multipv1_and_forced() -> None:
    pgn = """[Event "Fast MultiPV1 Test"]
[White "A"]
[Black "B"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3 Nf6 5. d3 Bg7 1-0
"""
    req_id = "test-fast-multipv1"
    async with websockets.connect(f"{BASE_WS}/ws/analyze") as ws:
        await ws.send(json.dumps({"pgn": pgn, "mode": "fast", "request_id": req_id}))
        messages: list[dict] = []
        while True:
            msg = json.loads(await ws.recv())
            messages.append(msg)
            if msg["type"] in ("summary", "error"):
                break

    started = messages[0]
    assert started["type"] == "started"
    assert started["mode"] == "fast"
    assert started["depth"] == 14
    assert started["max_sec_per_ply"] == 0.2

    plies = [m for m in messages if m["type"] == "ply"]
    assert len(plies) == 11  # ply 0..10
    for p in plies:
        assert len(p["top_lines"]) == 1, f"Expected 1 line in multipv=1 mode, got {len(p['top_lines'])}"

    non_zero_plies = [p for p in plies if p["ply"] > 0]
    # 1. e4 e5 2. Bc4/Qh5... -> e4, e5, Qh5, Nc6, Bc4 are in openings.json (or prefix)
    assert non_zero_plies[0]["classification"] == "book"
    assert messages[-1]["type"] == "summary"
    print("[OK] WebSocket /ws/analyze fast mode (multipv=1, book skip) passed")


def main() -> None:
    test_unit_helpers()

    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--host", HOST, "--port", str(PORT)],
        cwd=str(BACKEND_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        for _ in range(40):
            try:
                status, health = http_json("GET", "/api/health")
                if status == 200:
                    break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("Server failed to start within timeout")

        assert health == {"status": "ok", "engine_found": True}, f"Unexpected health: {health}"
        print(f"[OK] GET /api/health -> {health}")

        status, fen_res = http_json(
            "POST",
            "/api/analyze/fen",
            {"fen": chess.STARTING_FEN, "depth": 10, "multipv": 3},
        )
        assert status == 200, f"Unexpected status {status}: {fen_res}"
        assert fen_res["fen"] == chess.STARTING_FEN
        assert len(fen_res["top_lines"]) == 3
        assert "pv_uci" in fen_res["top_lines"][0] and "pv_san" in fen_res["top_lines"][0]
        print(
            f"[OK] POST /api/analyze/fen -> eval={fen_res['eval']}, "
            f"best={fen_res['top_lines'][0]['best_move_san']}, "
            f"pv_san={fen_res['top_lines'][0]['pv_san']}"
        )

        bad_status, _ = http_json("POST", "/api/analyze/fen", {"fen": "invalid-fen"})
        assert bad_status == 400, f"Expected 400 for invalid FEN, got {bad_status}"
        print("[OK] POST /api/analyze/fen invalid FEN rejected with 400")

        asyncio.run(test_ws_scholars_mate())
        asyncio.run(test_ws_fast_multipv1_and_forced())
        asyncio.run(test_contrasting_elo_games())
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    main()
