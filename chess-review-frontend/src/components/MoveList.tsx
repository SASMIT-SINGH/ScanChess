import React, { useEffect, useRef } from 'react';
import { CLASSIFICATION_META, type PlyAnalysis } from '../types/analysis';
import type { GameMoveNode } from '../utils/gameHistory';

interface MoveListProps {
  moves: GameMoveNode[];
  currentPly: number;
  analysisByPly: Map<number, PlyAnalysis>;
  onSelectPly: (ply: number) => void;
}

interface MovePair {
  moveNumber: number;
  white?: GameMoveNode;
  black?: GameMoveNode;
}

export const MoveList: React.FC<MoveListProps> = React.memo(
  ({ moves, currentPly, analysisByPly, onSelectPly }) => {
    const activeBtnRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
      activeBtnRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }, [currentPly]);

    const pairs: MovePair[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: moves[i],
        black: moves[i + 1],
      });
    }

    if (moves.length === 0) {
      return (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-[#8d8b85]">
          No move sequence loaded (custom position). Switch to Analysis mode to explore moves on the board.
        </div>
      );
    }

    const renderMoveCell = (move: GameMoveNode | undefined) => {
      if (!move) {
        return <div className="px-2 py-1" />;
      }
      const isActive = move.ply === currentPly;
      const plyData = analysisByPly.get(move.ply);
      const cls = plyData?.classification;
      const meta = cls ? CLASSIFICATION_META[cls] : null;

      return (
        <button
          ref={isActive ? activeBtnRef : undefined}
          type="button"
          onClick={() => onSelectPly(move.ply)}
          className={`flex items-center justify-between gap-1.5 rounded px-2 py-1 text-left text-sm font-medium transition-colors ${
            isActive
              ? 'bg-[#81b64c]/25 text-[#f0eee9] ring-1 ring-[#81b64c]/70'
              : 'text-[#d6d4ce] hover:bg-[#2c2a26]'
          }`}
        >
          <span className="truncate">{move.san}</span>
          {meta ? (
            <span
              className="shrink-0 rounded px-1 text-[10px] font-bold"
              style={{ color: meta.color, backgroundColor: meta.bgColor }}
              title={meta.label}
            >
              {meta.badge}
            </span>
          ) : null}
        </button>
      );
    };

    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <div className="grid grid-cols-[2.2rem_1fr_1fr] gap-y-0.5 gap-x-1">
          {pairs.map((pair) => (
            <React.Fragment key={pair.moveNumber}>
              <div className="flex items-center justify-end pr-2 text-xs font-mono text-[#7c7a74]">
                {pair.moveNumber}.
              </div>
              {renderMoveCell(pair.white)}
              {renderMoveCell(pair.black)}
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  },
);

MoveList.displayName = 'MoveList';
