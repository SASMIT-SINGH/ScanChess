import React, { useCallback, useMemo } from 'react';
import { Chess, Move } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import type { Arrow, ChessboardOptions, PieceDropHandlerArgs, SquareRenderer } from 'react-chessboard';
import {
  CLASSIFICATION_META,
  type MoveClassification,
  type SideSummary,
} from '../types/analysis';
import { EvalBar } from './EvalBar';

export interface PlayerBarInfo {
  name: string;
  rating?: string | number;
  summary?: SideSummary;
}

interface BoardPaneProps {
  fen: string;
  orientation: 'white' | 'black';
  winPct: number;
  evalLabel: string;
  lastMoveFrom?: string;
  lastMoveTo?: string;
  classification?: MoveClassification;
  isExploring: boolean;
  allowDragging: boolean;
  showCoordinates: boolean;
  showBestMoveArrow: boolean;
  bestMoveBeforeUci?: string | null;
  previewLineUci?: string | null;
  whitePlayer: PlayerBarInfo;
  blackPlayer: PlayerBarInfo;
  onExploreDrop: (nextFen: string, move: Move) => void;
}

function parseUciToArrow(uci: string | null | undefined, color: string): Arrow | null {
  if (!uci || uci.length < 4) return null;
  const startSquare = uci.slice(0, 2);
  const endSquare = uci.slice(2, 4);
  if (startSquare === endSquare) return null;
  return { startSquare, endSquare, color };
}

const PlayerStrip: React.FC<{ player: PlayerBarInfo; color: 'white' | 'black' }> = ({
  player,
  color,
}) => {
  return (
    <div className="flex items-center justify-between rounded-md bg-[#21201d] px-3 py-2 border border-[#302e2a]">
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`h-3.5 w-3.5 shrink-0 rounded-sm border ${
            color === 'white'
              ? 'bg-[#f0eee9] border-[#c4c1b8]'
              : 'bg-[#2a2825] border-[#57544d]'
          }`}
        />
        <span className="truncate text-sm font-semibold text-[#f0eee9]">
          {player.name || (color === 'white' ? 'White' : 'Black')}
        </span>
        {player.rating ? (
          <span className="shrink-0 rounded bg-[#2c2a26] px-1.5 py-0.5 text-xs font-medium text-[#b5b3ad]">
            {player.rating}
          </span>
        ) : null}
      </div>

      {player.summary ? (
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded bg-[#81b64c]/15 px-2 py-0.5 text-xs font-bold text-[#9bd165]">
            {player.summary.accuracy.toFixed(1)}%
          </span>
          {player.summary.estimated_elo !== null ? (
            <span
              className="text-xs tabular-nums text-[#9e9c96]"
              title="Est. Game Rating derived from Stockfish ACPL (unofficial heuristic)"
            >
              ~{player.summary.estimated_elo}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export const BoardPane: React.FC<BoardPaneProps> = React.memo(
  ({
    fen,
    orientation,
    winPct,
    evalLabel,
    lastMoveFrom,
    lastMoveTo,
    classification,
    isExploring,
    allowDragging,
    showCoordinates,
    showBestMoveArrow,
    bestMoveBeforeUci,
    previewLineUci,
    whitePlayer,
    blackPlayer,
    onExploreDrop,
  }) => {
    const squareStyles = useMemo<Record<string, React.CSSProperties>>(() => {
      const styles: Record<string, React.CSSProperties> = {};
      if (lastMoveFrom) {
        styles[lastMoveFrom] = { backgroundColor: 'rgba(247, 198, 49, 0.34)' };
      }
      if (lastMoveTo) {
        styles[lastMoveTo] = { backgroundColor: 'rgba(247, 198, 49, 0.42)' };
      }
      return styles;
    }, [lastMoveFrom, lastMoveTo]);

    const arrows = useMemo<Arrow[]>(() => {
      const list: Arrow[] = [];
      if (showBestMoveArrow && !isExploring) {
        const bestArrow = parseUciToArrow(bestMoveBeforeUci, 'rgba(129, 182, 76, 0.88)');
        if (bestArrow) list.push(bestArrow);
      }
      if (previewLineUci) {
        const previewArrow = parseUciToArrow(previewLineUci, 'rgba(56, 189, 248, 0.92)');
        if (previewArrow) list.push(previewArrow);
      }
      return list;
    }, [showBestMoveArrow, isExploring, bestMoveBeforeUci, previewLineUci]);

    const handlePieceDrop = useCallback(
      ({ sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
        if (!allowDragging || !targetSquare || sourceSquare === targetSquare) {
          return false;
        }
        try {
          const board = new Chess(fen);
          const move = board.move({
            from: sourceSquare,
            to: targetSquare,
            promotion: 'q',
          });
          if (!move) return false;
          onExploreDrop(board.fen(), move);
          return true;
        } catch {
          return false;
        }
      },
      [allowDragging, fen, onExploreDrop],
    );

    const badgeMeta =
      !isExploring && classification ? CLASSIFICATION_META[classification] : null;

    const squareRenderer = useCallback<SquareRenderer>(
      ({ square, children }) => {
        const showBadge = Boolean(badgeMeta && lastMoveTo === square);
        return (
          <div
            style={{
              width: '100%',
              height: '100%',
              position: 'relative',
              ...squareStyles[square],
            }}
          >
            {children}
            {showBadge && badgeMeta ? (
              <span
                className="pointer-events-none absolute -top-1 -right-1 z-20 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold text-white shadow-md ring-1 ring-black/40"
                style={{ backgroundColor: badgeMeta.color }}
                title={badgeMeta.label}
              >
                {badgeMeta.badge}
              </span>
            ) : null}
          </div>
        );
      },
      [badgeMeta, lastMoveTo, squareStyles],
    );

    const chessboardOptions = useMemo<ChessboardOptions>(
      () => ({
        id: 'chess-review-board',
        position: fen,
        boardOrientation: orientation,
        arrows,
        squareStyles,
        squareRenderer,
        onPieceDrop: handlePieceDrop,
        allowDragging,
        animationDurationInMs: 180,
        showNotation: showCoordinates,
        darkSquareStyle: { backgroundColor: '#769656' },
        lightSquareStyle: { backgroundColor: '#eeeed2' },
        boardStyle: {
          borderRadius: '4px',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
        },
      }),
      [
        fen,
        orientation,
        arrows,
        squareStyles,
        squareRenderer,
        handlePieceDrop,
        allowDragging,
        showCoordinates,
      ],
    );

    const topPlayer = orientation === 'white' ? blackPlayer : whitePlayer;
    const topColor = orientation === 'white' ? 'black' : 'white';
    const bottomPlayer = orientation === 'white' ? whitePlayer : blackPlayer;
    const bottomColor = orientation === 'white' ? 'white' : 'black';

    return (
      <div className="flex w-full max-w-[min(74vh,640px)] flex-col gap-2">
        <PlayerStrip player={topPlayer} color={topColor} />

        <div className="flex items-stretch gap-2">
          <EvalBar winPct={winPct} evalLabel={evalLabel} orientation={orientation} />
          <div className="aspect-square flex-1 min-w-0">
            <Chessboard options={chessboardOptions} />
          </div>
        </div>

        <PlayerStrip player={bottomPlayer} color={bottomColor} />
      </div>
    );
  },
);

BoardPane.displayName = 'BoardPane';
