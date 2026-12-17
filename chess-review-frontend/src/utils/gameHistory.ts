import { Chess, Move } from 'chess.js';
import type { SoundKind } from './sound';

export interface GameMoveNode {
  ply: number;
  san: string;
  uci: string;
  from: string;
  to: string;
  turn: 'white' | 'black';
  isCapture: boolean;
  isCheck: boolean;
  isCastle: boolean;
  sound: SoundKind;
}

export interface LoadedGame {
  initialFen: string;
  fens: string[];
  moves: GameMoveNode[];
  pgn: string;
  headers: Record<string, string>;
  isCustomFenOnly: boolean;
}

function moveToSound(move: Move): SoundKind {
  if (move.san.includes('+') || move.san.includes('#')) return 'check';
  if (move.isKingsideCastle() || move.isQueensideCastle()) return 'castle';
  if (move.isCapture()) return 'capture';
  return 'move';
}

export function getSoundForMove(move: Move): SoundKind {
  return moveToSound(move);
}

export function loadGameFromInput(rawInput: string): LoadedGame {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Please paste a valid PGN or FEN string.');
  }

  // Try parsing as FEN first if it looks like a single-line 6-field FEN
  const looksLikeFen =
    !trimmed.includes('\n') &&
    trimmed.split(/\s+/).length >= 4 &&
    trimmed.split('/').length === 8;

  if (looksLikeFen) {
    try {
      const fenBoard = new Chess(trimmed);
      return {
        initialFen: fenBoard.fen(),
        fens: [fenBoard.fen()],
        moves: [],
        pgn: '',
        headers: {
          White: 'White',
          Black: 'Black',
          Event: 'Custom FEN Position',
          FEN: fenBoard.fen(),
        },
        isCustomFenOnly: true,
      };
    } catch {
      // Fall through to PGN parser
    }
  }

  const chess = new Chess();
  try {
    chess.loadPgn(trimmed);
  } catch (err) {
    throw new Error(err instanceof Error ? `Invalid PGN or FEN: ${err.message}` : 'Invalid PGN or FEN.');
  }

  const verboseMoves = chess.history({ verbose: true });
  const headers = chess.getHeaders();

  if (verboseMoves.length === 0) {
    throw new Error('No legal moves found in PGN. To inspect a board position, paste a valid FEN.');
  }

  const initialFen = verboseMoves[0].before;
  const fens: string[] = [initialFen];
  const moves: GameMoveNode[] = verboseMoves.map((mv, index) => {
    fens.push(mv.after);
    return {
      ply: index + 1,
      san: mv.san,
      uci: mv.lan,
      from: mv.from,
      to: mv.to,
      turn: mv.color === 'w' ? 'white' : 'black',
      isCapture: mv.isCapture(),
      isCheck: mv.san.includes('+') || mv.san.includes('#'),
      isCastle: mv.isKingsideCastle() || mv.isQueensideCastle(),
      sound: moveToSound(mv),
    };
  });

  return {
    initialFen,
    fens,
    moves,
    pgn: trimmed,
    headers,
    isCustomFenOnly: false,
  };
}
