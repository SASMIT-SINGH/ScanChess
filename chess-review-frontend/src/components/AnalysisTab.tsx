import React from 'react';
import { CornerDownLeft, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import {
  ANALYSIS_MODE_OPTIONS,
  type AnalysisMode,
  type AnalysisStatus,
  type EngineLine,
} from '../types/analysis';
import type { AnalysisProgress } from '../hooks/useStockfishAnalysis';

interface AnalysisTabProps {
  lines: EngineLine[];
  currentMode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  status: AnalysisStatus;
  progress: AnalysisProgress;
  isExploring: boolean;
  isFenLoading: boolean;
  fenError: string | null;
  wsError: string | null;
  onHoverLine: (uci: string | null) => void;
  onClickLine: (line: EngineLine) => void;
  onReturnToGame: () => void;
  onRetryWs: () => void;
}

export const AnalysisTab: React.FC<AnalysisTabProps> = ({
  lines,
  currentMode,
  onChangeMode,
  status,
  progress,
  isExploring,
  isFenLoading,
  fenError,
  wsError,
  onHoverLine,
  onClickLine,
  onReturnToGame,
  onRetryWs,
}) => {
  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0;

  return (
    <div className="flex flex-col gap-3 border-b border-[#302e2a] p-3">
      {/* Speed mode selector + status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[#9e9c96]">Speed</span>
          <div className="flex rounded-md bg-[#1a1916] p-0.5 border border-[#302e2a]">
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

        {isFenLoading ? (
          <span className="inline-flex items-center gap-1 text-xs text-[#9bd165]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Evaluating
          </span>
        ) : (
          <span className="text-[11px] text-[#8d8b85]">Drag pieces to explore</span>
        )}
      </div>

      {/* Exploration banner */}
      {isExploring ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2">
          <span className="text-xs font-medium text-sky-200">
            Exploring custom variation
          </span>
          <button
            type="button"
            onClick={onReturnToGame}
            className="inline-flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-xs font-bold text-[#101318] hover:bg-sky-400"
          >
            <CornerDownLeft className="h-3 w-3" />
            Return to Game
          </button>
        </div>
      ) : null}

      {/* WS progress */}
      {!isExploring && status === 'analyzing' ? (
        <div className="rounded-md bg-[#1a1916] p-2 border border-[#302e2a]">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-[#d6d4ce]">
              <Sparkles className="h-3 w-3 animate-pulse text-[#81b64c]" />
              Scanning move {progress.completed} / {progress.total || '?'}
            </span>
            <span className="font-mono text-[#9e9c96]">{pct}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#2c2a26]">
            <div
              className="h-full rounded-full bg-[#81b64c] transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Error banner */}
      {(isExploring ? fenError : wsError) ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-[#ca3431]/40 bg-[#ca3431]/12 px-3 py-2 text-xs text-[#f4b0ae]">
          <span className="truncate">{isExploring ? fenError : wsError}</span>
          {!isExploring ? (
            <button
              type="button"
              onClick={onRetryWs}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-[#ca3431] px-2 py-1 font-semibold text-white hover:bg-[#b52c29]"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Top 3 Stockfish lines */}
      <div className="space-y-1.5">
        {lines.length === 0 ? (
          <div className="rounded-md border border-[#2c2a26] bg-[#1a1916] px-3 py-4 text-center text-xs text-[#8d8b85]">
            {isFenLoading || status === 'analyzing'
              ? 'Waiting for Stockfish lines...'
              : 'No engine lines available for this position yet.'}
          </div>
        ) : (
          lines.slice(0, 3).map((line, index) => {
            const isWhitePositive = line.cp >= 0;
            return (
              <button
                key={`${index}-${line.best_move_uci ?? 'none'}`}
                type="button"
                onMouseEnter={() => onHoverLine(line.pv_uci[0] ?? null)}
                onMouseLeave={() => onHoverLine(null)}
                onClick={() => onClickLine(line)}
                className="flex w-full items-start gap-2.5 rounded-md border border-[#2e2c27] bg-[#1a1916] px-2.5 py-2 text-left transition-colors hover:border-[#4b4840] hover:bg-[#24221e]"
              >
                <span
                  className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                    isWhitePositive
                      ? 'bg-[#f0eee9] text-[#161512]'
                      : 'bg-[#32302b] text-[#f0eee9]'
                  }`}
                >
                  {line.eval}
                </span>
                <span className="text-xs leading-relaxed text-[#d6d4ce] font-mono break-words">
                  {line.pv_san.length > 0 ? line.pv_san.join(' ') : 'Terminal position'}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
