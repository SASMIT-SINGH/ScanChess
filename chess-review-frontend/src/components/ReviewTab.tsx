import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Compass, Info, RefreshCw, Sparkles, Square } from 'lucide-react';
import {
  ANALYSIS_MODE_OPTIONS,
  CLASSIFICATION_META,
  type AnalysisMode,
  type AnalysisStatus,
  type MoveClassification,
  type PlyAnalysis,
  type SideSummary,
  type SummaryMessage,
} from '../types/analysis';
import type { AnalysisProgress } from '../hooks/useStockfishAnalysis';
import { CoachCard, type RetryFeedbackState } from './CoachCard';
import { EvalGraph } from './EvalGraph';

interface ReviewTabProps {
  status: AnalysisStatus;
  progress: AnalysisProgress;
  currentMode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  analysisByPly: Map<number, PlyAnalysis>;
  totalPlies: number;
  summary: SummaryMessage | null;
  activePly: PlyAnalysis | undefined;
  currentPlyNumber: number;
  openingName: string | null;
  error: string | null;
  hasMoves: boolean;
  reviewMode: 'normal' | 'show-best' | 'retry';
  retryState: RetryFeedbackState | null;
  keyMomentsCount: number;
  keyMomentIndex: number | null;
  onSelectPly: (ply: number) => void;
  onRetryScan: () => void;
  onCancelScan: () => void;
  onShowBestMove: () => void;
  onBackToMove: () => void;
  onStartRetry: () => void;
  onCancelRetry: () => void;
  onStartKeyReview: () => void;
  onNextKeyMoment: () => void;
}

const ALL_CLASSIFICATIONS: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function formatEloTooltip(side: SideSummary): string {
  if (side.elo_source === 'insufficient_moves' || side.estimated_elo === null) {
    return `Need at least 5 eligible non-book, non-forced moves to estimate rating (analyzed: ${side.analyzed_move_count}).`;
  }
  const anchorNote =
    side.elo_source === 'stockfish_anchored'
      ? ' blended with the PGN player rating anchor'
      : '';
  return `Unofficial estimate derived from Stockfish centipawn loss (ACPL ${side.acpl?.toFixed(1) ?? 'N/A'} -> engine-only ${side.engine_only_elo ?? 'N/A'})${anchorNote}; not Chess.com's proprietary formula.`;
}

const SideSummaryCard: React.FC<{ label: string; side: SideSummary }> = ({ label, side }) => {
  const displayRating =
    side.estimated_elo !== null ? String(Math.round(side.estimated_elo / 50) * 50) : 'N/A';
  const displayAcpl = side.acpl !== null ? side.acpl.toFixed(1) : 'N/A';
  const tooltip = formatEloTooltip(side);

  return (
    <div className="rounded-md border border-[#2f2d28] bg-[#21201d] p-2">
      <div className="text-[11px] font-semibold text-[#9e9c96]">{label}</div>
      <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
        <span className="text-xl font-extrabold tabular-nums text-[#f0eee9]">
          {side.accuracy.toFixed(1)}%
        </span>
        <span className="text-[11px] font-semibold tabular-nums text-[#b5b3ad]">
          ACPL: {displayAcpl}
        </span>
      </div>
      <div
        className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-[#9e9c96]"
        title={tooltip}
      >
        <span>Est. Game Rating:</span>
        <span className="font-bold text-[#e8e6e3]">{displayRating}</span>
        <Info className="h-3 w-3 shrink-0 text-[#7c7a74]" />
      </div>
    </div>
  );
};

export const ReviewTab: React.FC<ReviewTabProps> = ({
  status,
  progress,
  currentMode,
  onChangeMode,
  analysisByPly,
  totalPlies,
  summary,
  activePly,
  currentPlyNumber,
  openingName,
  error,
  hasMoves,
  reviewMode,
  retryState,
  keyMomentsCount,
  keyMomentIndex,
  onSelectPly,
  onRetryScan,
  onCancelScan,
  onShowBestMove,
  onBackToMove,
  onStartRetry,
  onCancelRetry,
  onStartKeyReview,
  onNextKeyMoment,
}) => {
  const [showBreakdown, setShowBreakdown] = useState(true);

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0;

  return (
    <div className="flex flex-col gap-2.5 overflow-y-auto border-b border-[#302e2a] p-3 max-h-[58%]">
      {/* Coach Commentary Card at top */}
      <CoachCard
        activePly={activePly}
        currentPlyNumber={currentPlyNumber}
        reviewMode={reviewMode}
        retryState={retryState}
        onShowBestMove={onShowBestMove}
        onBackToMove={onBackToMove}
        onStartRetry={onStartRetry}
        onCancelRetry={onCancelRetry}
      />

      {/* Evaluation Graph */}
      <EvalGraph
        analysisByPly={analysisByPly}
        totalPlies={totalPlies}
        currentPly={currentPlyNumber}
        onSelectPly={onSelectPly}
      />

      {/* Speed Mode + Scan Controls */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[#9e9c96]">Speed</span>
          <div className="flex rounded-md border border-[#302e2a] bg-[#1a1916] p-0.5">
            {ANALYSIS_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.description}
                onClick={() => onChangeMode(opt.id)}
                className={`rounded px-2 py-0.5 text-xs font-semibold transition-colors ${
                  currentMode === opt.id
                    ? 'bg-[#81b64c] text-[#161512]'
                    : 'text-[#b5b3ad] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {hasMoves ? (
          status === 'analyzing' ? (
            <button
              type="button"
              onClick={onCancelScan}
              className="inline-flex items-center gap-1 rounded-md border border-[#44413b] bg-[#262421] px-2.5 py-1 text-xs font-semibold text-[#e8e6e3] hover:bg-[#32302b]"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={onRetryScan}
              className="inline-flex items-center gap-1 rounded-md bg-[#81b64c]/20 px-2.5 py-1 text-xs font-semibold text-[#9bd165] hover:bg-[#81b64c]/30"
            >
              <RefreshCw className="h-3 w-3" />
              {status === 'done' ? 'Re-scan' : 'Run Review'}
            </button>
          )
        ) : null}
      </div>

      {/* Progress bar while scanning */}
      {status === 'analyzing' ? (
        <div className="rounded-md border border-[#302e2a] bg-[#1a1916] p-2">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-[#d6d4ce]">
              <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#81b64c]" />
              Scanning move {progress.completed} / {progress.total || '?'}
            </span>
            <span className="font-mono tabular-nums text-[#9e9c96]">{pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2c2a26]">
            <div
              className="h-full rounded-full bg-[#81b64c] transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Retry banner on error */}
      {status === 'error' && error ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-[#ca3431]/40 bg-[#ca3431]/12 px-3 py-2 text-xs text-[#f4b0ae]">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={onRetryScan}
            className="shrink-0 rounded bg-[#ca3431] px-2 py-1 font-semibold text-white hover:bg-[#b52c29]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Opening name */}
      {openingName ? (
        <div className="rounded-md border border-[#2c2a26] bg-[#1a1916] px-2.5 py-1.5 text-xs text-[#c7c5be]">
          <span className="font-semibold text-[#8d8b85]">Opening: </span>
          {openingName}
        </div>
      ) : null}

      {/* Game Review Summary Card */}
      {summary ? (
        <div className="space-y-2 rounded-lg border border-[#34322d] bg-[#1a1916] p-2.5">
          {/* Accuracy, ACPL & Est. Game Rating */}
          <div className="grid grid-cols-2 gap-2">
            <SideSummaryCard label="White Accuracy" side={summary.white} />
            <SideSummaryCard label="Black Accuracy" side={summary.black} />
          </div>

          {/* Start Review / Next Key Moment Walkthrough */}
          {keyMomentsCount > 0 ? (
            keyMomentIndex === null ? (
              <button
                type="button"
                onClick={onStartKeyReview}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#81b64c] py-1.5 text-xs font-bold text-[#161512] transition-colors hover:bg-[#91c75b]"
              >
                <Compass className="h-3.5 w-3.5" />
                Start Review ({keyMomentsCount} Key Moments)
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#81b64c]/40 bg-[#81b64c]/12 px-2.5 py-1.5">
                <span className="text-xs font-semibold tabular-nums text-[#d7f0be]">
                  Key Moment {keyMomentIndex + 1} / {keyMomentsCount}
                </span>
                <button
                  type="button"
                  onClick={onNextKeyMoment}
                  className="inline-flex items-center gap-1 rounded bg-[#81b64c] px-2.5 py-1 text-xs font-bold text-[#161512] hover:bg-[#91c75b]"
                >
                  {keyMomentIndex + 1 < keyMomentsCount ? 'Next Key Moment' : 'Finish Review'}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          ) : (
            <div className="rounded-md bg-[#21201d] px-2.5 py-1.5 text-center text-[11px] text-[#9bd165]">
              Clean game — no blunders, misses, or mistakes found.
            </div>
          )}

          {/* Classification Breakdown Toggle */}
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="flex w-full items-center justify-between pt-0.5 text-[11px] font-semibold text-[#9e9c96] hover:text-[#e8e6e3]"
          >
            <span>Classification Breakdown</span>
            {showBreakdown ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showBreakdown ? (
            <div className="grid grid-cols-[1fr_2.4rem_2.4rem] gap-y-1 border-t border-[#2c2a26] pt-1.5 text-[11px]">
              <span className="font-semibold text-[#7c7a74]">Category</span>
              <span className="text-center font-semibold text-[#b5b3ad]">W</span>
              <span className="text-center font-semibold text-[#b5b3ad]">B</span>
              {ALL_CLASSIFICATIONS.map((cls) => {
                const wCount = summary.white.counts[cls] ?? 0;
                const bCount = summary.black.counts[cls] ?? 0;
                const meta = CLASSIFICATION_META[cls];
                return (
                  <React.Fragment key={cls}>
                    <span className="flex items-center gap-1.5 font-medium" style={{ color: meta.color }}>
                      <span className="inline-block w-4 text-center font-bold">{meta.badge}</span>
                      {meta.label}
                    </span>
                    <span className="text-center font-mono tabular-nums text-[#e8e6e3]">{wCount}</span>
                    <span className="text-center font-mono tabular-nums text-[#e8e6e3]">{bCount}</span>
                  </React.Fragment>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
