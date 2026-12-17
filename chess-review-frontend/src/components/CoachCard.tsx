import React from 'react';
import { Bot, CheckCircle2, CornerDownLeft, Eye, RotateCcw, XCircle } from 'lucide-react';
import { CLASSIFICATION_META, type PlyAnalysis } from '../types/analysis';
import { generateCoachCommentary } from '../utils/coachCommentary';

export interface RetryFeedbackState {
  targetPly: number;
  feedback: string;
  outcome: 'prompt' | 'checking' | 'success' | 'good-alt' | 'bad-alt';
}

interface CoachCardProps {
  activePly: PlyAnalysis | undefined;
  currentPlyNumber: number;
  reviewMode: 'normal' | 'show-best' | 'retry';
  retryState: RetryFeedbackState | null;
  onShowBestMove: () => void;
  onBackToMove: () => void;
  onStartRetry: () => void;
  onCancelRetry: () => void;
}

export const CoachCard: React.FC<CoachCardProps> = React.memo(
  ({
    activePly,
    currentPlyNumber,
    reviewMode,
    retryState,
    onShowBestMove,
    onBackToMove,
    onStartRetry,
    onCancelRetry,
  }) => {
    const commentary = generateCoachCommentary(activePly);
    const cls = activePly?.classification;
    const meta = cls ? CLASSIFICATION_META[cls] : null;
    const hasBestLine = Boolean(
      currentPlyNumber > 0 && activePly?.best_line_before_uci && activePly.best_line_before_uci.length > 0,
    );
    const canRetry = Boolean(
      currentPlyNumber > 0 &&
        activePly?.best_move_before_uci &&
        cls &&
        cls !== 'book' &&
        cls !== 'forced',
    );
    const isBlunderOrMistake =
      cls === 'inaccuracy' || cls === 'mistake' || cls === 'miss' || cls === 'blunder';

    return (
      <div className="rounded-lg border border-[#36342f] bg-[#1a1916] p-3 shadow-sm">
        <div className="flex items-start gap-2.5">
          {/* Coach Avatar */}
          <div
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#3c3a34] bg-[#262421] text-[#9bd165]"
            aria-hidden="true"
          >
            <Bot className="h-4 w-4" />
          </div>

          <div className="min-w-0 flex-1">
            {/* Header badge */}
            <div className="mb-1 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8d8b85]">
                  Coach
                </span>
                {meta && currentPlyNumber > 0 ? (
                  <span
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-extrabold"
                    style={{ color: meta.color, backgroundColor: meta.bgColor }}
                  >
                    <span>{meta.badge}</span>
                    <span>{meta.label}</span>
                  </span>
                ) : null}
              </div>
              {typeof activePly?.move_accuracy === 'number' && currentPlyNumber > 0 ? (
                <span className="font-mono text-[11px] font-semibold tabular-nums text-[#9e9c96]">
                  {activePly.move_accuracy.toFixed(0)}% acc
                </span>
              ) : null}
            </div>

            {/* Speech Bubble Text or Retry Feedback */}
            {reviewMode === 'retry' && retryState ? (
              <div
                className={`rounded-md border px-2.5 py-2 text-xs leading-relaxed ${
                  retryState.outcome === 'success' || retryState.outcome === 'good-alt'
                    ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#d7f0be]'
                    : retryState.outcome === 'bad-alt'
                      ? 'border-[#ca3431]/50 bg-[#ca3431]/15 text-[#f6bdbb]'
                      : 'border-sky-500/40 bg-sky-500/10 text-sky-100'
                }`}
              >
                <div className="flex items-start gap-1.5">
                  {retryState.outcome === 'success' ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9bd165]" />
                  ) : retryState.outcome === 'bad-alt' ? (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ee6b5a]" />
                  ) : null}
                  <span>{retryState.feedback}</span>
                </div>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#e2e0da]">{commentary}</p>
            )}

            {/* Action Buttons */}
            {currentPlyNumber > 0 && (hasBestLine || canRetry) ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {reviewMode === 'show-best' ? (
                  <button
                    type="button"
                    onClick={onBackToMove}
                    className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-200 hover:bg-sky-500/30"
                  >
                    <CornerDownLeft className="h-3 w-3" />
                    Back to Move
                  </button>
                ) : hasBestLine ? (
                  <button
                    type="button"
                    onClick={onShowBestMove}
                    className="inline-flex items-center gap-1 rounded-md border border-[#3a3833] bg-[#262421] px-2.5 py-1 text-xs font-semibold text-[#e8e6e3] hover:bg-[#32302b]"
                  >
                    <Eye className="h-3 w-3 text-[#9bd165]" />
                    Show Best Move
                  </button>
                ) : null}

                {reviewMode === 'retry' ? (
                  <button
                    type="button"
                    onClick={onCancelRetry}
                    className="inline-flex items-center gap-1 rounded-md border border-[#3a3833] bg-[#262421] px-2.5 py-1 text-xs font-semibold text-[#c7c5be] hover:bg-[#32302b]"
                  >
                    <CornerDownLeft className="h-3 w-3" />
                    Exit Retry
                  </button>
                ) : canRetry ? (
                  <button
                    type="button"
                    onClick={onStartRetry}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      isBlunderOrMistake
                        ? 'bg-[#81b64c] text-[#161512] hover:bg-[#91c75b]'
                        : 'border border-[#3a3833] bg-[#262421] text-[#e8e6e3] hover:bg-[#32302b]'
                    }`}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  },
);

CoachCard.displayName = 'CoachCard';
