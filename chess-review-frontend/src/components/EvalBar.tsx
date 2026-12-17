import React from 'react';

interface EvalBarProps {
  winPct: number;
  evalLabel: string;
  orientation: 'white' | 'black';
}

export const EvalBar: React.FC<EvalBarProps> = React.memo(({ winPct, evalLabel, orientation }) => {
  const clampedWin = Math.max(2, Math.min(98, winPct));
  const whiteAdvantage = winPct >= 50;
  const displayScore = evalLabel || '0.0';

  // When White is at bottom: White bar grows from bottom.
  // When Black is at bottom (flipped): White bar grows from top.
  const isWhiteBottom = orientation === 'white';

  return (
    <div
      className="relative flex w-7 shrink-0 flex-col overflow-hidden rounded-sm border border-[#3a3833] bg-[#2a2825] select-none"
      aria-label={`Evaluation ${displayScore}`}
      title={`Evaluation: ${displayScore} (White win probability ${winPct.toFixed(1)}%)`}
    >
      {isWhiteBottom ? (
        <div className="relative flex w-full flex-1 flex-col justify-end bg-[#2b2926]">
          <div
            className="w-full bg-[#f0eee9] transition-[height] duration-300 ease-out"
            style={{ height: `${clampedWin}%` }}
          />
        </div>
      ) : (
        <div className="relative flex w-full flex-1 flex-col justify-start bg-[#2b2926]">
          <div
            className="w-full bg-[#f0eee9] transition-[height] duration-300 ease-out"
            style={{ height: `${clampedWin}%` }}
          />
        </div>
      )}

      {/* Midpoint 0.0 tick */}
      <div className="pointer-events-none absolute top-1/2 left-0 right-0 h-px bg-[#81b64c]/40" />

      {/* Score label positioned at winning side's end */}
      {whiteAdvantage ? (
        <span
          className={`pointer-events-none absolute left-0 right-0 text-center text-[10px] font-bold tracking-tight text-[#161512] ${
            isWhiteBottom ? 'bottom-1.5' : 'top-1.5'
          }`}
        >
          {displayScore}
        </span>
      ) : (
        <span
          className={`pointer-events-none absolute left-0 right-0 text-center text-[10px] font-bold tracking-tight text-[#f0eee9] ${
            isWhiteBottom ? 'top-1.5' : 'bottom-1.5'
          }`}
        >
          {displayScore}
        </span>
      )}
    </div>
  );
});

EvalBar.displayName = 'EvalBar';
