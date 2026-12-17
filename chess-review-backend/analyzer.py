import io
import json
import math
import os
import threading
import time
from pathlib import Path
from typing import Any

import chess
import chess.engine
import chess.pgn

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_ENGINE_REL = "./engine/stockfish.exe"


def _resolve_engine_path() -> Path:
    env_path = os.getenv("STOCKFISH_PATH")
    if env_path:
        candidate = Path(env_path)
        return candidate if candidate.is_absolute() else (BASE_DIR / candidate).resolve()
    default_path = (BASE_DIR / DEFAULT_ENGINE_REL).resolve()
    if not default_path.exists():
        # Handle Windows double-extension filename if present locally.
        fallback_path = (BASE_DIR / "engine" / "stockfish.exe.exe").resolve()
        if fallback_path.exists():
            return fallback_path
    return default_path


def _parse_int_env(name: str, default: int, minimum: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return max(minimum, int(raw))
    except ValueError:
        return default


def _parse_allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]


ENGINE_PATH: Path = _resolve_engine_path()
STOCKFISH_THREADS: int = _parse_int_env("STOCKFISH_THREADS", 6, 1)
STOCKFISH_HASH: int = _parse_int_env("STOCKFISH_HASH", 512, 16)
ALLOWED_ORIGINS: list[str] = _parse_allowed_origins()
DEFAULT_MAX_SEC_PER_PLY: float = 0.2
DEFAULT_FEN_MAX_SEC: float = 1.0

REVIEW_PRESETS: dict[str, tuple[int, float]] = {
    "fast": (14, 0.2),
    "balanced": (16, 0.5),
    "deep": (18, 1.2),
}

_ENGINE_LOCK = threading.Lock()
_SHARED_ENGINE: chess.engine.SimpleEngine | None = None

CLASSIFICATION_LABELS: tuple[str, ...] = (
    "book",
    "forced",
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
)

PIECE_VALUES: dict[chess.PieceType, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 100,
}

_OPENINGS_PATH = BASE_DIR / "openings.json"
with _OPENINGS_PATH.open("r", encoding="utf-8") as _f:
    OPENINGS: dict[str, str] = json.load(_f)

BOOK_PREFIXES: set[str] = set()
for _seq in OPENINGS:
    _moves = _seq.split()
    for _i in range(1, len(_moves) + 1):
        BOOK_PREFIXES.add(" ".join(_moves[:_i]))


def empty_classification_counts() -> dict[str, int]:
    """Return a zeroed dictionary containing every move classification label."""
    return {label: 0 for label in CLASSIFICATION_LABELS}


def engine_exists() -> bool:
    """Return True if the configured Stockfish binary exists on disk."""
    return ENGINE_PATH.is_file()


def create_engine() -> chess.engine.SimpleEngine:
    """Spawn and configure a Stockfish SimpleEngine process."""
    if not engine_exists():
        raise FileNotFoundError(f"Stockfish engine not found at {ENGINE_PATH}")
    engine = chess.engine.SimpleEngine.popen_uci(str(ENGINE_PATH))
    config: dict[str, int] = {}
    if "Threads" in engine.options:
        opt = engine.options["Threads"]
        threads = max(opt.min or 1, min(opt.max or STOCKFISH_THREADS, STOCKFISH_THREADS))
        config["Threads"] = threads
    if "Hash" in engine.options:
        opt = engine.options["Hash"]
        hash_mb = max(opt.min or 16, min(opt.max or STOCKFISH_HASH, STOCKFISH_HASH))
        config["Hash"] = hash_mb
    if config:
        engine.configure(config)
    print(f"[TIMING] Engine started and configured: {config} ({ENGINE_PATH})")
    return engine


def quit_engine(engine: chess.engine.SimpleEngine | None) -> None:
    """Safely terminate a Stockfish SimpleEngine process."""
    if engine is not None:
        try:
            engine.quit()
        except Exception:
            pass


def _get_or_create_shared_engine() -> chess.engine.SimpleEngine:
    """Return the persistent shared Stockfish engine, creating it if needed (caller holds _ENGINE_LOCK)."""
    global _SHARED_ENGINE
    if _SHARED_ENGINE is None:
        _SHARED_ENGINE = create_engine()
    return _SHARED_ENGINE


def close_shared_engine() -> None:
    """Terminate the persistent shared Stockfish engine if running."""
    global _SHARED_ENGINE
    with _ENGINE_LOCK:
        quit_engine(_SHARED_ENGINE)
        _SHARED_ENGINE = None


def resolve_review_params(
    mode: Any = None,
    depth: Any = None,
    max_sec_per_ply: Any = None,
) -> tuple[str, int, float]:
    """Resolve (mode, depth, max_sec_per_ply) from preset name and optional overrides."""
    mode_key = str(mode).strip().lower() if isinstance(mode, str) else "fast"
    if mode_key not in REVIEW_PRESETS:
        mode_key = "fast"
    preset_depth, preset_time = REVIEW_PRESETS[mode_key]

    if depth is None:
        resolved_depth = preset_depth
    else:
        try:
            resolved_depth = max(1, min(int(depth), 20))
        except (TypeError, ValueError):
            resolved_depth = preset_depth

    if max_sec_per_ply is None:
        resolved_time = preset_time
    else:
        try:
            resolved_time = max(0.02, min(float(max_sec_per_ply), 10.0))
        except (TypeError, ValueError):
            resolved_time = preset_time

    return mode_key, resolved_depth, resolved_time


def cp_to_win_percent(cp: float) -> float:
    """Convert centipawns (White's perspective) to White's win probability (0-100)."""
    exponent = max(-100.0, min(100.0, -0.00368208 * cp))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(exponent)) - 1.0)


def mover_win_percent(white_win_pct: float, turn: str) -> float:
    """Convert White's win probability to the side-to-move's win probability."""
    return white_win_pct if turn == "white" else 100.0 - white_win_pct


def compute_move_accuracy(win_pct_loss: float, is_book_or_forced: bool = False) -> float:
    """Compute per-move accuracy (0-100) using the Lichess accuracy curve."""
    if is_book_or_forced:
        return 100.0
    loss = max(0.0, win_pct_loss)
    accuracy = 103.1668 * math.exp(-0.04354 * loss) - 3.1669
    return max(0.0, min(100.0, accuracy))


def compute_game_accuracy(
    win_pct_history: list[float],
    side_ply_indices: list[int],
    side_accuracies: list[float],
) -> float:
    """Blend volatility-weighted mean and harmonic mean for overall side accuracy."""
    if not side_accuracies:
        return 0.0

    n_plies = len(win_pct_history)
    window_size = max(2, min(8, n_plies // 10 + 2))
    half_window = window_size // 2

    weights: list[float] = []
    for ply_idx in side_ply_indices:
        if n_plies <= 1:
            weights.append(0.5)
            continue
        start = max(0, min(ply_idx - half_window, n_plies - window_size))
        end = min(n_plies, start + window_size)
        window = win_pct_history[start:end]
        mean_val = sum(window) / len(window)
        variance = sum((val - mean_val) ** 2 for val in window) / len(window)
        stdev = math.sqrt(variance)
        weights.append(max(0.5, min(12.0, stdev)))

    total_weight = sum(weights)
    weighted_mean = (
        sum(acc * wt for acc, wt in zip(side_accuracies, weights)) / total_weight
        if total_weight > 0
        else sum(side_accuracies) / len(side_accuracies)
    )
    harmonic_mean = len(side_accuracies) / sum(1.0 / max(1.0, acc) for acc in side_accuracies)
    blended = (weighted_mean + harmonic_mean) / 2.0
    return round(max(0.0, min(100.0, blended)), 2)


def _parse_pgn_rating(raw: str | None) -> int | None:
    """Parse a PGN Elo header value if it is an integer in [100, 3500]."""
    if not raw:
        return None
    try:
        val = int(str(raw).strip())
    except ValueError:
        return None
    return val if 100 <= val <= 3500 else None


def _line_clamped_cp(line: dict[str, Any]) -> int:
    """Clamp White-perspective evaluation to [-1000, +1000] for standard ACPL calculation."""
    eval_str = str(line.get("eval", ""))
    cp_val = int(line.get("cp", 0))
    if eval_str.startswith("M"):
        return 1000 if cp_val > 0 else -1000
    return max(-1000, min(1000, cp_val))


def compute_clamped_cp_loss(
    prev_line: dict[str, Any],
    curr_line: dict[str, Any],
    turn: str,
) -> int:
    """Compute mover-perspective centipawn loss clamped to [-1000, +1000] eval bounds."""
    eval_before = _line_clamped_cp(prev_line)
    eval_after = _line_clamped_cp(curr_line)
    before_mover = eval_before if turn == "white" else -eval_before
    after_mover = eval_after if turn == "white" else -eval_after
    return max(0, before_mover - after_mover)


def compute_elo_summary_from_acpl(
    cp_losses: list[int],
    side_pgn_elo_raw: str | None,
    other_pgn_elo_raw: str | None,
) -> dict[str, Any]:
    """Compute ACPL and unofficial Stockfish-driven Elo estimates for one side.

    # Unofficial heuristic estimate from Stockfish ACPL (not Chess.com's private formula).
    """
    analyzed_move_count = len(cp_losses)
    acpl = round(sum(cp_losses) / analyzed_move_count, 1) if analyzed_move_count > 0 else None

    if analyzed_move_count < 5 or acpl is None:
        return {
            "acpl": acpl,
            "estimated_elo": None,
            "engine_only_elo": None,
            "elo_source": "insufficient_moves",
            "analyzed_move_count": analyzed_move_count,
        }

    # Unofficial public heuristic: 3100 * exp(-0.01 * acpl), clamped to [100, 3200].
    engine_elo_raw = 3100.0 * math.exp(-0.01 * acpl)
    engine_elo_clamped = max(100.0, min(3200.0, engine_elo_raw))
    engine_only_elo = int(round(engine_elo_clamped))

    side_elo = _parse_pgn_rating(side_pgn_elo_raw)
    other_elo = _parse_pgn_rating(other_pgn_elo_raw)

    if side_elo is not None and other_elo is not None:
        # Unofficial rating-anchored heuristic blending PGN Elo with Stockfish ACPL Elo.
        blended = 0.45 * side_elo + 0.55 * engine_elo_clamped
        anchored = max(max(100.0, side_elo - 600.0), min(min(3200.0, side_elo + 600.0), blended))
        estimated_elo = int(round(anchored / 50.0) * 50)
        elo_source = "stockfish_anchored"
    else:
        estimated_elo = int(round(engine_elo_clamped / 50.0) * 50)
        elo_source = "stockfish_acpl_only"

    return {
        "acpl": acpl,
        "estimated_elo": estimated_elo,
        "engine_only_elo": engine_only_elo,
        "elo_source": elo_source,
        "analyzed_move_count": analyzed_move_count,
    }


def _score_to_eval_and_cp(score: chess.engine.PovScore, board: chess.Board) -> tuple[str, int]:
    """Normalize a python-chess PovScore to White's perspective (eval_str, cp_equiv)."""
    white_score = score.white()
    if white_score.is_mate():
        mate_in = white_score.mate()
        assert mate_in is not None
        # Handle MateGiven (mate_in == 0): White delivered mate if it is Black's turn.
        is_white_mate = (mate_in > 0) or (mate_in == 0 and board.turn == chess.BLACK)
        sign = 1 if is_white_mate else -1
        cp_equiv = sign * max(9000, 10000 - abs(mate_in) * 10)
        if mate_in == 0:
            eval_str = "M0" if is_white_mate else "M-0"
        else:
            eval_str = f"M{mate_in}"
        return eval_str, cp_equiv

    cp_equiv = white_score.score() or 0
    return f"{cp_equiv / 100:+.2f}", cp_equiv


def _pv_to_san(board: chess.Board, pv: list[chess.Move], max_moves: int = 6) -> list[str]:
    """Convert up to max_moves PV moves into a list of SAN strings."""
    temp = board.copy(stack=False)
    san_list: list[str] = []
    for move in pv[:max_moves]:
        if not temp.is_legal(move):
            break
        san_list.append(temp.san(move))
        temp.push(move)
    return san_list


def make_terminal_lines(board: chess.Board) -> list[dict[str, Any]]:
    """Build evaluation lines for terminal positions (checkmate/draw) without invoking Stockfish."""
    if board.is_checkmate():
        is_white_mate = board.turn == chess.BLACK
        eval_str = "M0" if is_white_mate else "M-0"
        cp_equiv = 10000 if is_white_mate else -10000
        win_pct = 100.0 if is_white_mate else 0.0
    else:
        eval_str = "+0.00"
        cp_equiv = 0
        win_pct = 50.0

    return [
        {
            "eval": eval_str,
            "cp": cp_equiv,
            "win_pct": win_pct,
            "best_move_uci": None,
            "best_move_san": None,
            "pv_uci": [],
            "pv_san": [],
        }
    ]


def make_book_lines(prev_lines: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Build lightweight evaluation lines for skipped opening book moves."""
    if prev_lines:
        base = prev_lines[0]
        eval_str = base["eval"]
        cp_equiv = base["cp"]
        win_pct = base["win_pct"]
    else:
        eval_str = "+0.20"
        cp_equiv = 20
        win_pct = round(cp_to_win_percent(20), 2)

    return [
        {
            "eval": eval_str,
            "cp": cp_equiv,
            "win_pct": win_pct,
            "best_move_uci": None,
            "best_move_san": None,
            "pv_uci": [],
            "pv_san": [],
        }
    ]


def shift_forced_lines(
    prev_lines: list[dict[str, Any]],
    forced_move_uci: str,
    board_after: chess.Board,
) -> list[dict[str, Any]] | None:
    """Reuse previous PV/eval after a forced (1-legal-move) ply when the PV continues."""
    if not prev_lines:
        return None
    base = prev_lines[0]
    eval_str = str(base.get("eval", ""))
    if eval_str.startswith("M"):
        return None
    pv_uci = list(base.get("pv_uci") or [])
    pv_san = list(base.get("pv_san") or [])
    if len(pv_uci) < 2 or pv_uci[0] != forced_move_uci:
        return None

    next_pv_uci = pv_uci[1:]
    next_pv_san = pv_san[1:]
    next_best_uci = next_pv_uci[0]
    next_best_san = next_pv_san[0] if next_pv_san else None
    if next_best_san is None:
        try:
            mv = chess.Move.from_uci(next_best_uci)
            if board_after.is_legal(mv):
                next_best_san = board_after.san(mv)
        except ValueError:
            next_best_san = None

    return [
        {
            "eval": eval_str,
            "cp": base["cp"],
            "win_pct": base["win_pct"],
            "best_move_uci": next_best_uci,
            "best_move_san": next_best_san,
            "pv_uci": next_pv_uci,
            "pv_san": next_pv_san,
        }
    ]


def _format_info_lines(board: chess.Board, info_list: list[Any]) -> list[dict[str, Any]]:
    lines: list[dict[str, Any]] = []
    for info in info_list:
        score = info["score"]
        pv = info.get("pv", [])
        eval_str, cp_equiv = _score_to_eval_and_cp(score, board)
        pv_uci = [m.uci() for m in pv[:6]]
        pv_san = _pv_to_san(board, pv, max_moves=6)

        lines.append(
            {
                "eval": eval_str,
                "cp": cp_equiv,
                "win_pct": round(cp_to_win_percent(cp_equiv), 2),
                "best_move_uci": pv[0].uci() if pv else None,
                "best_move_san": board.san(pv[0]) if pv else None,
                "pv_uci": pv_uci,
                "pv_san": pv_san,
            }
        )
    return lines


def analyze_position(
    engine: chess.engine.SimpleEngine,
    board: chess.Board,
    depth: int = 14,
    multipv: int = 1,
    ply: int | None = None,
    max_sec: float | None = DEFAULT_MAX_SEC_PER_PLY,
    game: object | None = None,
) -> list[dict[str, Any]]:
    """Run synchronous Stockfish analysis on a board position and format top MultiPV lines."""
    if board.legal_moves.count() == 0:
        return make_terminal_lines(board)

    limit = (
        chess.engine.Limit(depth=depth, time=max_sec)
        if max_sec is not None
        else chess.engine.Limit(depth=depth)
    )
    t0 = time.perf_counter()
    raw_info = engine.analyse(board, limit, multipv=multipv, game=game)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    info_list = [raw_info] if isinstance(raw_info, dict) else list(raw_info)

    if info_list and os.getenv("SCAN_TIMING_LOG", "0") == "1":
        primary_info = info_list[0]
        reached_depth = primary_info.get("depth")
        nps = primary_info.get("nps")
        ply_label = f"ply={ply}" if ply is not None else "fen"
        print(
            f"[TIMING] {ply_label} elapsed={elapsed_ms:.1f}ms "
            f"depth={reached_depth} nps={nps} multipv={multipv}"
        )

    return _format_info_lines(board, info_list)


def analyze_position_shared(
    board: chess.Board,
    depth: int = 14,
    multipv: int = 1,
    ply: int | None = None,
    max_sec: float | None = DEFAULT_MAX_SEC_PER_PLY,
    game: object | None = None,
) -> list[dict[str, Any]]:
    """Analyze a board using the persistent locked Stockfish instance, restarting on engine failure."""
    global _SHARED_ENGINE
    if board.legal_moves.count() == 0:
        return make_terminal_lines(board)

    with _ENGINE_LOCK:
        for attempt in range(2):
            engine = _get_or_create_shared_engine()
            try:
                return analyze_position(
                    engine,
                    board,
                    depth=depth,
                    multipv=multipv,
                    ply=ply,
                    max_sec=max_sec,
                    game=game,
                )
            except (chess.engine.EngineError, BrokenPipeError, EOFError, OSError):
                quit_engine(_SHARED_ENGINE)
                _SHARED_ENGINE = None
                if attempt == 1:
                    raise
    return []


def analyze_fen_position(
    fen: str,
    depth: int = 14,
    multipv: int = 3,
    max_sec: float | None = DEFAULT_FEN_MAX_SEC,
) -> dict[str, Any]:
    """Analyze a single FEN position using the persistent shared Stockfish engine."""
    board = chess.Board(fen)
    lines = analyze_position_shared(
        board,
        depth=depth,
        multipv=multipv,
        max_sec=max_sec,
        game=object(),
    )

    primary = lines[0] if lines else {"eval": "+0.00", "cp": 0, "win_pct": 50.0}
    return {
        "fen": board.fen(),
        "eval": primary["eval"],
        "cp": primary["cp"],
        "win_pct": primary["win_pct"],
        "top_lines": lines,
    }


def parse_pgn_moves(pgn_text: str) -> tuple[chess.pgn.Game, list[chess.Move]]:
    """Parse PGN text into a chess.pgn.Game and its mainline moves."""
    if not pgn_text or not pgn_text.strip():
        raise ValueError("PGN text is empty")
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if not game:
        raise ValueError("Invalid PGN")
    moves = list(game.mainline_moves())
    if not moves:
        raise ValueError("PGN contains no legal mainline moves")
    return game, moves


class OpeningTracker:
    """Tracks whether the game remains in the opening book and stores the latest opening name."""

    def __init__(self, is_standard_start: bool) -> None:
        self.in_book: bool = is_standard_start
        self.uci_history: list[str] = []
        self.opening_name: str | None = None

    def step(self, ply: int, move_uci: str) -> tuple[bool, str | None]:
        """Advance one ply and return (is_book_move, latest_opening_name)."""
        if not self.in_book or ply > 20:
            self.in_book = False
            return False, self.opening_name

        self.uci_history.append(move_uci)
        key = " ".join(self.uci_history)
        if key in OPENINGS:
            self.opening_name = OPENINGS[key]
        if key in BOOK_PREFIXES:
            return True, self.opening_name

        self.in_book = False
        return False, self.opening_name


def _see_on_square(board: chess.Board, target_sq: chess.Square) -> int:
    """Compute Static Exchange Evaluation (SEE) gain on target_sq for board.turn."""
    target_piece = board.piece_at(target_sq)
    if target_piece is None:
        return 0

    best_cap: chess.Move | None = None
    best_attacker_val = 10_000
    for move in board.legal_moves:
        if move.to_square != target_sq or not board.is_capture(move):
            continue
        attacker = board.piece_at(move.from_square)
        if attacker is None:
            continue
        attacker_val = PIECE_VALUES[attacker.piece_type]
        if attacker_val < best_attacker_val:
            best_attacker_val = attacker_val
            best_cap = move

    if best_cap is None:
        return 0

    captured_val = PIECE_VALUES[target_piece.piece_type]
    board.push(best_cap)
    gain = max(0, captured_val - _see_on_square(board, target_sq))
    board.pop()
    return gain


def detect_sacrifice(board_before: chess.Board, move: chess.Move, board_after: chess.Board) -> bool:
    """Detect whether move gives up non-pawn material that is not favorably recaptured."""
    moved_piece = board_before.piece_at(move.from_square)
    if moved_piece is None:
        return False

    mover_color = board_before.turn
    opp_color = board_after.turn

    # 1. Direct sacrifice on destination square (non-pawn, non-king piece placed en prise).
    if moved_piece.piece_type not in (chess.PAWN, chess.KING):
        captured_val = 0
        if board_before.is_capture(move):
            cap_piece = board_before.piece_at(move.to_square)
            captured_val = PIECE_VALUES[cap_piece.piece_type] if cap_piece else PIECE_VALUES[chess.PAWN]
        opp_see = _see_on_square(board_after.copy(stack=False), move.to_square)
        if opp_see - captured_val >= 2:
            return True

    # 2. Quiet/discovered sacrifice leaving another non-pawn piece newly capturable.
    if not board_before.is_check():
        null_before = board_before.copy(stack=False)
        null_before.turn = opp_color
        temp_after = board_after.copy(stack=False)
        for sq, piece in board_after.piece_map().items():
            if sq == move.to_square:
                continue
            if piece.color != mover_color or piece.piece_type in (chess.PAWN, chess.KING):
                continue
            if not board_after.is_attacked_by(opp_color, sq):
                continue
            opp_see_after = _see_on_square(temp_after, sq)
            if opp_see_after >= 2:
                opp_see_before = _see_on_square(null_before, sq)
                if opp_see_before < 2:
                    return True

    return False


def _line_is_mate_for(line: dict[str, Any], side: str) -> bool:
    eval_str = str(line.get("eval", ""))
    cp_val = int(line.get("cp", 0))
    if not eval_str.startswith("M"):
        return False
    return cp_val > 0 if side == "white" else cp_val < 0


def classify_move(
    *,
    turn: str,
    move_uci: str,
    legal_move_count: int,
    is_book: bool,
    is_sacrifice: bool,
    prev_lines: list[dict[str, Any]],
    curr_lines: list[dict[str, Any]],
    prev_ply_win_pct_loss: float,
) -> tuple[str, float, float]:
    """Classify a move and return (classification, win_pct_loss, move_accuracy)."""
    opp_turn = "black" if turn == "white" else "white"
    prev_primary = prev_lines[0]
    curr_primary = curr_lines[0]

    win_before = mover_win_percent(prev_primary["win_pct"], turn)
    win_after = mover_win_percent(curr_primary["win_pct"], turn)
    win_pct_loss = max(0.0, win_before - win_after)

    if is_book:
        return "book", round(win_pct_loss, 2), 100.0

    if legal_move_count == 1:
        return "forced", round(win_pct_loss, 2), 100.0

    best_before_uci = prev_primary.get("best_move_uci")
    is_engine_top = move_uci == best_before_uci

    # Brilliant: sound non-pawn sacrifice in a non-already-crushing position.
    if is_sacrifice and win_pct_loss <= 1.5 and win_before < 85.0 and win_after >= 25.0:
        acc = compute_move_accuracy(win_pct_loss)
        return "brilliant", round(win_pct_loss, 2), round(acc, 2)

    # Great: only strong move in a sharp position (large gap between #1 and #2).
    if is_engine_top and len(prev_lines) >= 2:
        second_win = mover_win_percent(prev_lines[1]["win_pct"], turn)
        if (win_before - second_win) >= 15.0:
            acc = compute_move_accuracy(win_pct_loss)
            return "great", round(win_pct_loss, 2), round(acc, 2)

    if is_engine_top or win_pct_loss <= 1.0:
        classification = "best"
    elif win_pct_loss <= 2.5:
        classification = "excellent"
    elif win_pct_loss <= 5.0:
        classification = "good"
    elif win_pct_loss <= 10.0:
        classification = "inaccuracy"
    else:
        prev_opp_mate = _line_is_mate_for(prev_primary, opp_turn)
        curr_opp_mate = _line_is_mate_for(curr_primary, opp_turn)
        allowed_mate = (not prev_opp_mate) and curr_opp_mate

        prev_mover_mate = _line_is_mate_for(prev_primary, turn)
        curr_mover_mate = _line_is_mate_for(curr_primary, turn)
        missed_mate = prev_mover_mate and (not curr_mover_mate) and win_after >= 45.0
        missed_punishment = prev_ply_win_pct_loss >= 10.0 and win_before >= 65.0 and win_after >= 45.0

        if not allowed_mate and (missed_mate or missed_punishment):
            classification = "miss"
        elif allowed_mate or win_pct_loss > 20.0:
            classification = "blunder"
        else:
            classification = "mistake"

    acc = compute_move_accuracy(win_pct_loss)
    return classification, round(win_pct_loss, 2), round(acc, 2)
