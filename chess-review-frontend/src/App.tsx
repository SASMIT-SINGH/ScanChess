import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Move } from 'chess.js';
import { Activity, BookOpen, Cpu, Upload } from 'lucide-react';
import { API_BASE_URL, checkBackendHealth } from './config';
import { SAMPLE_GAMES } from './data/sampleGames';
import { useFenAnalysis } from './hooks/useFenAnalysis';
import { useStockfishAnalysis } from './hooks/useStockfishAnalysis';
import { getSoundForMove, loadGameFromInput, type LoadedGame } from './utils/gameHistory';
import { playChessSound } from './utils/sound';
import { AnalysisTab } from './components/AnalysisTab';
import { BoardPane, type PlayerBarInfo } from './components/BoardPane';
import type { RetryFeedbackState } from './components/CoachCard';
import { ImportModal } from './components/ImportModal';
import { MoveList } from './components/MoveList';
import { ReviewTab } from './components/ReviewTab';
import { TransportControls } from './components/TransportControls';
import {
  getAnalysisModeConfig,
  type AnalysisMode,
  type EngineLine,
  type FenAnalysisResponse,
  type ImportedGameSummary,
  type MoveClassification,
} from './types/analysis';

type SidebarTab = 'review' | 'analysis';
type BackendHealthState = 'checking' | 'ready' | 'no-engine' | 'offline';
type ReviewMode = 'normal' | 'show-best' | 'retry';

const KEY_MOMENT_CLASSES = new Set<MoveClassification>([
  'brilliant',
  'great',
  'miss',
  'blunder',
  'mistake',
]);

interface RetryInternalState extends RetryFeedbackState {
  boardFen: string;
  lastMove?: { from: string; to: string };
}

export function App(): React.JSX.Element {
  const [loadedGame, setLoadedGame] = useState<LoadedGame>(() =>
    loadGameFromInput(SAMPLE_GAMES[0].pgn),
  );
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [activeTab, setActiveTab] = useState<SidebarTab>('review');
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showCoordinates, setShowCoordinates] = useState<boolean>(true);
  const [showBestMoveArrow, setShowBestMoveArrow] = useState<boolean>(true);
  const [backendHealth, setBackendHealth] = useState<BackendHealthState>('checking');

  // Off-mainline exploration state (Analysis tab)
  const [exploredFen, setExploredFen] = useState<string | null>(null);
  const [exploredLastMove, setExploredLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [previewLineUci, setPreviewLineUci] = useState<string | null>(null);

  // Review interactive modes: Show Best Move animation & Retry puzzle
  const [reviewMode, setReviewMode] = useState<ReviewMode>('normal');
  const [bestLineFen, setBestLineFen] = useState<string | null>(null);
  const [bestLineLastMove, setBestLineLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [retryState, setRetryState] = useState<RetryInternalState | null>(null);
  const [keyMomentIndex, setKeyMomentIndex] = useState<number | null>(null);

  const retryTimerRef = useRef<number | null>(null);
  const bestLineTimerRef = useRef<number | null>(null);

  const {
    status: wsStatus,
    progress,
    currentMode,
    currentDepth,
    setMode,
    analysisByPly,
    summary,
    error: wsError,
    startAnalysis,
    cancelAnalysis,
  } = useStockfishAnalysis('fast');

  const clearReviewTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (bestLineTimerRef.current !== null) {
      window.clearInterval(bestLineTimerRef.current);
      bestLineTimerRef.current = null;
    }
  }, []);

  const exitReviewSubMode = useCallback(() => {
    clearReviewTimers();
    setReviewMode('normal');
    setBestLineFen(null);
    setBestLineLastMove(null);
    setRetryState(null);
  }, [clearReviewTimers]);

  const refreshHealth = useCallback(async () => {
    try {
      const health = await checkBackendHealth();
      setBackendHealth(health.status === 'ok' && health.engine_found ? 'ready' : 'no-engine');
    } catch {
      setBackendHealth('offline');
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => {
      void refreshHealth();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshHealth]);

  // Start Stockfish WebSocket review when initial game loads
  useEffect(() => {
    if (!loadedGame.isCustomFenOnly && loadedGame.pgn) {
      startAnalysis(loadedGame.pgn, 'fast');
    }
    return () => {
      clearReviewTimers();
      cancelAnalysis();
    };
    // Run once on mount for the default sample game; subsequent loads trigger startAnalysis directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalPlies = loadedGame.moves.length;
  const mainlineFen = loadedGame.fens[currentPly] ?? loadedGame.initialFen;
  const isExploring = exploredFen !== null;

  const displayFen =
    reviewMode === 'show-best' && bestLineFen
      ? bestLineFen
      : reviewMode === 'retry' && retryState
        ? retryState.boardFen
        : (exploredFen ?? mainlineFen);

  const shouldRunFenAnalysis = activeTab === 'analysis';
  const modeMaxSec = Math.max(1.0, getAnalysisModeConfig(currentMode).maxSecPerPly);

  const {
    fenAnalysis,
    analyzedFen,
    isLoading: isFenLoading,
    error: fenError,
  } = useFenAnalysis(
    shouldRunFenAnalysis ? displayFen : null,
    currentDepth,
    shouldRunFenAnalysis,
    modeMaxSec,
  );

  const activePlyAnalysis = analysisByPly.get(currentPly);
  const matchingFenAnalysis = analyzedFen === displayFen ? fenAnalysis : null;

  const keyMoments = useMemo<number[]>(() => {
    const list: number[] = [];
    for (let ply = 1; ply <= totalPlies; ply += 1) {
      const item = analysisByPly.get(ply);
      if (item?.classification && KEY_MOMENT_CLASSES.has(item.classification)) {
        list.push(ply);
      }
    }
    return list;
  }, [analysisByPly, totalPlies]);

  // Sync Eval Bar smoothly
  const activeWinPct = useMemo(() => {
    if (shouldRunFenAnalysis && matchingFenAnalysis) return matchingFenAnalysis.win_pct;
    if (!isExploring && activePlyAnalysis) return activePlyAnalysis.win_pct;
    if (fenAnalysis) return fenAnalysis.win_pct;
    return 50;
  }, [shouldRunFenAnalysis, matchingFenAnalysis, isExploring, activePlyAnalysis, fenAnalysis]);

  const activeEvalLabel = useMemo(() => {
    if (shouldRunFenAnalysis && matchingFenAnalysis) return matchingFenAnalysis.eval;
    if (!isExploring && activePlyAnalysis) return activePlyAnalysis.eval;
    if (fenAnalysis) return fenAnalysis.eval;
    return '0.0';
  }, [shouldRunFenAnalysis, matchingFenAnalysis, isExploring, activePlyAnalysis, fenAnalysis]);

  const activeTopLines = useMemo<EngineLine[]>(() => {
    if (shouldRunFenAnalysis) {
      if (matchingFenAnalysis) return matchingFenAnalysis.top_lines;
      if (!isExploring && activePlyAnalysis?.top_lines?.length) {
        return activePlyAnalysis.top_lines;
      }
      return [];
    }
    return activePlyAnalysis?.top_lines ?? [];
  }, [shouldRunFenAnalysis, matchingFenAnalysis, isExploring, activePlyAnalysis]);

  const activeMove = currentPly > 0 ? loadedGame.moves[currentPly - 1] : undefined;
  const lastMoveFrom =
    reviewMode === 'show-best'
      ? bestLineLastMove?.from
      : reviewMode === 'retry'
        ? retryState?.lastMove?.from
        : isExploring
          ? exploredLastMove?.from
          : activeMove?.from;
  const lastMoveTo =
    reviewMode === 'show-best'
      ? bestLineLastMove?.to
      : reviewMode === 'retry'
        ? retryState?.lastMove?.to
        : isExploring
          ? exploredLastMove?.to
          : activeMove?.to;

  const goToPly = useCallback(
    (targetPly: number, preserveKeyIndex = false) => {
      const clamped = Math.max(0, Math.min(totalPlies, targetPly));
      exitReviewSubMode();
      setExploredFen(null);
      setExploredLastMove(null);
      setPreviewLineUci(null);
      if (!preserveKeyIndex) {
        setKeyMomentIndex(null);
      }

      setCurrentPly((prev) => {
        if (clamped > prev && clamped > 0) {
          const mv = loadedGame.moves[clamped - 1];
          if (mv) playChessSound(mv.sound, isMuted);
        } else if (clamped < prev) {
          playChessSound('move', isMuted);
        }
        return clamped;
      });
    },
    [totalPlies, loadedGame.moves, isMuted, exitReviewSubMode],
  );

  // Auto-replay timer
  useEffect(() => {
    if (!isPlaying) return;
    if (currentPly >= totalPlies) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      goToPly(currentPly + 1);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [isPlaying, currentPly, totalPlies, goToPly]);

  // Keyboard navigation (disabled inside inputs/textareas/modals)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isImportOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        goToPly(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        goToPly(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        goToPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        goToPly(totalPlies);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isImportOpen, currentPly, totalPlies, goToPly]);

  const handleImportInput = useCallback(
    (input: string): string | null => {
      try {
        const nextGame = loadGameFromInput(input);
        cancelAnalysis();
        exitReviewSubMode();
        setIsPlaying(false);
        setExploredFen(null);
        setExploredLastMove(null);
        setPreviewLineUci(null);
        setKeyMomentIndex(null);
        setLoadedGame(nextGame);
        setCurrentPly(0);

        if (nextGame.isCustomFenOnly) {
          setActiveTab('analysis');
        } else {
          setActiveTab('review');
          startAnalysis(nextGame.pgn, currentMode);
        }
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Unable to parse input.';
      }
    },
    [cancelAnalysis, exitReviewSubMode, startAnalysis, currentMode],
  );

  const handleImportPlatformGame = useCallback(
    (game: ImportedGameSummary): string | null => {
      try {
        const parsed = loadGameFromInput(game.pgn);
        const enrichedHeaders: Record<string, string> = {
          ...parsed.headers,
          White: game.white_username || parsed.headers.White || 'White',
          Black: game.black_username || parsed.headers.Black || 'Black',
          ...(game.white_rating ? { WhiteElo: String(game.white_rating) } : {}),
          ...(game.black_rating ? { BlackElo: String(game.black_rating) } : {}),
        };
        const nextGame: LoadedGame = {
          ...parsed,
          headers: enrichedHeaders,
        };

        cancelAnalysis();
        exitReviewSubMode();
        setIsPlaying(false);
        setExploredFen(null);
        setExploredLastMove(null);
        setPreviewLineUci(null);
        setKeyMomentIndex(null);
        setOrientation(game.user_color);
        setLoadedGame(nextGame);
        setCurrentPly(0);
        setActiveTab('review');
        if (!nextGame.isCustomFenOnly && nextGame.pgn) {
          startAnalysis(nextGame.pgn, currentMode);
        }
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to load selected game PGN.';
      }
    },
    [cancelAnalysis, exitReviewSubMode, startAnalysis, currentMode],
  );
  const handleChangeMode = useCallback(
    (nextMode: AnalysisMode) => {
      setMode(nextMode);
      if (!loadedGame.isCustomFenOnly && loadedGame.pgn) {
        exitReviewSubMode();
        startAnalysis(loadedGame.pgn, nextMode);
      }
    },
    [setMode, loadedGame, exitReviewSubMode, startAnalysis],
  );

  const handleRetryScan = useCallback(() => {
    void refreshHealth();
    if (!loadedGame.isCustomFenOnly && loadedGame.pgn) {
      exitReviewSubMode();
      startAnalysis(loadedGame.pgn, currentMode);
    }
  }, [refreshHealth, loadedGame, exitReviewSubMode, startAnalysis, currentMode]);

  const handleShowBestMove = useCallback(() => {
    if (currentPly <= 0 || !activePlyAnalysis?.best_line_before_uci?.length) return;
    const lineMoves = activePlyAnalysis.best_line_before_uci.slice(0, 4);
    const startFen = loadedGame.fens[currentPly - 1] ?? loadedGame.initialFen;

    clearReviewTimers();
    setIsPlaying(false);
    setReviewMode('show-best');
    setBestLineFen(startFen);
    setBestLineLastMove(null);

    const simBoard = new Chess(startFen);
    let stepIndex = 0;

    const advanceOne = () => {
      if (stepIndex >= lineMoves.length) {
        if (bestLineTimerRef.current !== null) {
          window.clearInterval(bestLineTimerRef.current);
          bestLineTimerRef.current = null;
        }
        return;
      }
      const uci = lineMoves[stepIndex];
      stepIndex += 1;
      try {
        const mv = simBoard.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : 'q',
        });
        if (!mv) return;
        setBestLineFen(simBoard.fen());
        setBestLineLastMove({ from: mv.from, to: mv.to });
        playChessSound(getSoundForMove(mv), isMuted);
      } catch {
        // Ignore invalid PV step
      }
    };

    // Play the first move quickly, then step remaining continuation moves
    retryTimerRef.current = window.setTimeout(() => {
      advanceOne();
      if (lineMoves.length > 1) {
        bestLineTimerRef.current = window.setInterval(advanceOne, 650);
      }
    }, 180);
  }, [currentPly, activePlyAnalysis, loadedGame, clearReviewTimers, isMuted]);

  const handleStartRetry = useCallback(() => {
    if (currentPly <= 0 || !activePlyAnalysis?.best_move_before_uci) return;
    const preFen = loadedGame.fens[currentPly - 1] ?? loadedGame.initialFen;
    const turn = activePlyAnalysis.turn ?? (currentPly % 2 === 1 ? 'white' : 'black');

    clearReviewTimers();
    setIsPlaying(false);
    setReviewMode('retry');
    setRetryState({
      targetPly: currentPly,
      boardFen: preFen,
      outcome: 'prompt',
      feedback: `Your turn (${turn}): drag the right piece on the board to find a better move!`,
    });
  }, [currentPly, activePlyAnalysis, loadedGame, clearReviewTimers]);

  const handleBoardDrop = useCallback(
    (nextFen: string, move: Move) => {
      setIsPlaying(false);
      setPreviewLineUci(null);
      playChessSound(getSoundForMove(move), isMuted);

      if (reviewMode === 'retry' && retryState) {
        const targetPly = retryState.targetPly;
        const targetData = analysisByPly.get(targetPly);
        const bestUci = targetData?.best_move_before_uci ?? '';
        const bestSan = targetData?.best_move_before_san ?? bestUci;
        const turn = targetData?.turn ?? (targetPly % 2 === 1 ? 'white' : 'black');
        const preFen = loadedGame.fens[targetPly - 1] ?? loadedGame.initialFen;
        const attemptedUci = `${move.from}${move.to}${move.promotion ?? ''}`;
        const matchesBest =
          bestUci !== '' &&
          (attemptedUci === bestUci ||
            (!move.promotion && bestUci.length === 4 && attemptedUci.slice(0, 4) === bestUci));

        clearReviewTimers();

        if (matchesBest) {
          setRetryState({
            targetPly,
            boardFen: nextFen,
            lastMove: { from: move.from, to: move.to },
            outcome: 'success',
            feedback: `Nailed it! ${move.san} was the engine's best move.`,
          });
          retryTimerRef.current = window.setTimeout(() => {
            goToPly(Math.min(totalPlies, targetPly + 1), keyMomentIndex !== null);
          }, 1100);
          return;
        }

        // Check alternative move via POST /api/analyze/fen
        setRetryState({
          targetPly,
          boardFen: nextFen,
          lastMove: { from: move.from, to: move.to },
          outcome: 'checking',
          feedback: `Evaluating ${move.san}...`,
        });

        const preWinWhite = analysisByPly.get(targetPly - 1)?.win_pct ?? 50;
        const moverWinBefore = turn === 'white' ? preWinWhite : 100 - preWinWhite;

        void (async () => {
          try {
            const resp = await fetch(`${API_BASE_URL}/api/analyze/fen`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fen: nextFen, depth: currentDepth, multipv: 3 }),
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = (await resp.json()) as FenAnalysisResponse;
            const moverWinAfter = turn === 'white' ? data.win_pct : 100 - data.win_pct;
            const altLoss = Math.max(0, moverWinBefore - moverWinAfter);

            let outcome: 'good-alt' | 'bad-alt' = 'bad-alt';
            let feedback = '';
            if (altLoss <= 2.5) {
              outcome = 'good-alt';
              feedback = `Good alternative! ${move.san} (${data.eval}) maintains the position (-${altLoss.toFixed(1)}% win chance).`;
            } else if (altLoss <= 6.0) {
              outcome = 'good-alt';
              feedback = `Playable choice: ${move.san} (${data.eval}, -${altLoss.toFixed(1)}% win), though ${bestSan} was stronger.`;
            } else {
              outcome = 'bad-alt';
              feedback = `${move.san} still loses advantage (${data.eval}, -${altLoss.toFixed(1)}% win chance). Try again or click Show Best Move!`;
            }

            setRetryState((curr) =>
              curr && curr.targetPly === targetPly
                ? { ...curr, outcome, feedback }
                : curr,
            );

            // Reset board back to pre-move FEN so the user can immediately try another move
            retryTimerRef.current = window.setTimeout(() => {
              setRetryState((curr) =>
                curr && curr.targetPly === targetPly
                  ? { ...curr, boardFen: preFen, lastMove: undefined }
                  : curr,
              );
            }, 1300);
          } catch {
            setRetryState((curr) =>
              curr && curr.targetPly === targetPly
                ? {
                    ...curr,
                    boardFen: preFen,
                    lastMove: undefined,
                    outcome: 'bad-alt',
                    feedback: `${move.san} is not the best move (${bestSan}). Could not reach backend for alternative evaluation.`,
                  }
                : curr,
            );
          }
        })();
        return;
      }

      // Normal Analysis tab free exploration
      setExploredFen(nextFen);
      setExploredLastMove({ from: move.from, to: move.to });
    },
    [
      isMuted,
      reviewMode,
      retryState,
      analysisByPly,
      loadedGame.fens,
      loadedGame.initialFen,
      clearReviewTimers,
      goToPly,
      totalPlies,
      keyMomentIndex,
      currentDepth,
    ],
  );

  const handleClickAnalysisLine = useCallback(
    (line: EngineLine) => {
      const firstMoveUci = line.pv_uci[0];
      if (!firstMoveUci || firstMoveUci.length < 4) return;
      try {
        const board = new Chess(displayFen);
        const move = board.move({
          from: firstMoveUci.slice(0, 2),
          to: firstMoveUci.slice(2, 4),
          promotion: firstMoveUci.length > 4 ? firstMoveUci[4] : 'q',
        });
        if (!move) return;
        exitReviewSubMode();
        setActiveTab('analysis');
        setExploredFen(board.fen());
        setExploredLastMove({ from: move.from, to: move.to });
        playChessSound(getSoundForMove(move), isMuted);
      } catch {
        setPreviewLineUci(firstMoveUci);
      }
    },
    [displayFen, exitReviewSubMode, isMuted],
  );

  const handleReturnToGame = useCallback(() => {
    setExploredFen(null);
    setExploredLastMove(null);
    setPreviewLineUci(null);
  }, []);

  const handleTabSwitch = useCallback(
    (tab: SidebarTab) => {
      setActiveTab(tab);
      exitReviewSubMode();
      if (tab === 'review') {
        setExploredFen(null);
        setExploredLastMove(null);
        setPreviewLineUci(null);
      }
    },
    [exitReviewSubMode],
  );

  const handleStartKeyReview = useCallback(() => {
    if (keyMoments.length === 0) return;
    setIsPlaying(false);
    setKeyMomentIndex(0);
    goToPly(keyMoments[0], true);
  }, [keyMoments, goToPly]);

  const handleNextKeyMoment = useCallback(() => {
    if (keyMomentIndex === null) return;
    const nextIdx = keyMomentIndex + 1;
    if (nextIdx >= keyMoments.length) {
      setKeyMomentIndex(null);
      exitReviewSubMode();
      return;
    }
    setKeyMomentIndex(nextIdx);
    goToPly(keyMoments[nextIdx], true);
  }, [keyMomentIndex, keyMoments, goToPly, exitReviewSubMode]);

  const whitePlayer = useMemo<PlayerBarInfo>(
    () => ({
      name: loadedGame.headers.White || 'White',
      rating: loadedGame.headers.WhiteElo,
      summary: summary?.white,
    }),
    [loadedGame.headers.White, loadedGame.headers.WhiteElo, summary?.white],
  );

  const blackPlayer = useMemo<PlayerBarInfo>(
    () => ({
      name: loadedGame.headers.Black || 'Black',
      rating: loadedGame.headers.BlackElo,
      summary: summary?.black,
    }),
    [loadedGame.headers.Black, loadedGame.headers.BlackElo, summary?.black],
  );

  const latestOpeningName =
    activePlyAnalysis?.opening_name ?? summary?.opening_name ?? null;

  const allowDragging =
    activeTab === 'analysis' ||
    (reviewMode === 'retry' &&
      retryState?.lastMove === undefined &&
      retryState?.outcome !== 'checking' &&
      retryState?.outcome !== 'success');

  return (
    <div className="flex min-h-screen flex-col bg-[#161512] text-[#e8e6e3]">
      {/* Top Navbar */}
      <header className="flex items-center justify-between border-b border-[#2c2a26] bg-[#1b1a17] px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#81b64c]/20 text-[#9bd165]">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-extrabold tracking-tight text-[#f0eee9] sm:text-base">
              Chess Review
            </h1>
            <p className="hidden text-[11px] text-[#8d8b85] sm:block">
              {loadedGame.headers.Event || 'Game Analysis'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void refreshHealth()}
            title="Click to re-check backend engine status"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#34322d] bg-[#21201d] px-2.5 py-1 text-xs font-medium text-[#d6d4ce] hover:border-[#4b4840]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                backendHealth === 'ready'
                  ? 'bg-[#81b64c]'
                  : backendHealth === 'no-engine'
                    ? 'bg-amber-400'
                    : backendHealth === 'checking'
                      ? 'bg-sky-400 animate-pulse'
                      : 'bg-[#ca3431]'
              }`}
            />
            <span>
              {backendHealth === 'ready'
                ? 'Engine Ready'
                : backendHealth === 'no-engine'
                  ? 'Engine Missing'
                  : backendHealth === 'checking'
                    ? 'Checking...'
                    : 'Backend Offline'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#81b64c] px-3 py-1.5 text-xs font-bold text-[#161512] transition-colors hover:bg-[#91c75b] sm:text-sm"
          >
            <Upload className="h-4 w-4" />
            Import Game
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-5 p-4 lg:flex-row lg:items-start lg:justify-center lg:p-6">
        {/* Left / Center: Board + Eval Bar */}
        <section className="flex flex-1 items-center justify-center">
          <BoardPane
            fen={displayFen}
            orientation={orientation}
            winPct={activeWinPct}
            evalLabel={activeEvalLabel}
            lastMoveFrom={lastMoveFrom}
            lastMoveTo={lastMoveTo}
            classification={activePlyAnalysis?.classification}
            isExploring={isExploring || reviewMode !== 'normal'}
            allowDragging={allowDragging}
            showCoordinates={showCoordinates}
            showBestMoveArrow={showBestMoveArrow && reviewMode === 'normal'}
            bestMoveBeforeUci={activePlyAnalysis?.best_move_before_uci}
            previewLineUci={previewLineUci}
            whitePlayer={whitePlayer}
            blackPlayer={blackPlayer}
            onExploreDrop={handleBoardDrop}
          />
        </section>

        {/* Right Sidebar */}
        <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-[#302e2a] bg-[#21201d] shadow-xl lg:h-[min(84vh,780px)] lg:w-[420px]">
          {/* Sidebar Tabs */}
          <div className="grid grid-cols-2 border-b border-[#302e2a] bg-[#1b1a17]">
            <button
              type="button"
              onClick={() => handleTabSwitch('review')}
              className={`flex items-center justify-center gap-2 border-b-2 py-3 text-sm font-bold transition-colors ${
                activeTab === 'review'
                  ? 'border-[#81b64c] bg-[#21201d] text-[#f0eee9]'
                  : 'border-transparent text-[#8d8b85] hover:text-[#d6d4ce]'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              Review
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('analysis')}
              className={`flex items-center justify-center gap-2 border-b-2 py-3 text-sm font-bold transition-colors ${
                activeTab === 'analysis'
                  ? 'border-[#81b64c] bg-[#21201d] text-[#f0eee9]'
                  : 'border-transparent text-[#8d8b85] hover:text-[#d6d4ce]'
              }`}
            >
              <Cpu className="h-4 w-4" />
              Analysis
            </button>
          </div>

          {/* Active Tab Panel */}
          {activeTab === 'review' ? (
            <ReviewTab
              status={wsStatus}
              progress={progress}
              currentMode={currentMode}
              onChangeMode={handleChangeMode}
              analysisByPly={analysisByPly}
              totalPlies={totalPlies}
              summary={summary}
              activePly={activePlyAnalysis}
              currentPlyNumber={currentPly}
              openingName={latestOpeningName}
              error={wsError}
              hasMoves={totalPlies > 0}
              reviewMode={reviewMode}
              retryState={retryState}
              keyMomentsCount={keyMoments.length}
              keyMomentIndex={keyMomentIndex}
              onSelectPly={(ply) => {
                setIsPlaying(false);
                goToPly(ply);
              }}
              onRetryScan={handleRetryScan}
              onCancelScan={cancelAnalysis}
              onShowBestMove={handleShowBestMove}
              onBackToMove={exitReviewSubMode}
              onStartRetry={handleStartRetry}
              onCancelRetry={exitReviewSubMode}
              onStartKeyReview={handleStartKeyReview}
              onNextKeyMoment={handleNextKeyMoment}
            />
          ) : (
            <AnalysisTab
              lines={activeTopLines}
              currentMode={currentMode}
              onChangeMode={handleChangeMode}
              status={wsStatus}
              progress={progress}
              isExploring={isExploring}
              isFenLoading={isFenLoading}
              fenError={fenError}
              wsError={wsError}
              onHoverLine={setPreviewLineUci}
              onClickLine={handleClickAnalysisLine}
              onReturnToGame={handleReturnToGame}
              onRetryWs={handleRetryScan}
            />
          )}

          {/* Scrollable Move List */}
          <MoveList
            moves={loadedGame.moves}
            currentPly={currentPly}
            analysisByPly={analysisByPly}
            onSelectPly={(ply) => {
              setIsPlaying(false);
              goToPly(ply);
            }}
          />

          {/* Bottom Controls */}
          <TransportControls
            currentPly={currentPly}
            totalPlies={totalPlies}
            isPlaying={isPlaying}
            isMuted={isMuted}
            showCoordinates={showCoordinates}
            showBestMoveArrow={showBestMoveArrow}
            onFirst={() => {
              setIsPlaying(false);
              goToPly(0);
            }}
            onPrev={() => {
              setIsPlaying(false);
              goToPly(currentPly - 1);
            }}
            onTogglePlay={() => {
              if (currentPly >= totalPlies) {
                goToPly(0);
                setIsPlaying(true);
              } else {
                setIsPlaying((p) => !p);
              }
            }}
            onNext={() => {
              setIsPlaying(false);
              goToPly(currentPly + 1);
            }}
            onLast={() => {
              setIsPlaying(false);
              goToPly(totalPlies);
            }}
            onFlipBoard={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            onToggleMute={() => setIsMuted((m) => !m)}
            onToggleCoordinates={() => setShowCoordinates((c) => !c)}
            onToggleBestMoveArrow={() => setShowBestMoveArrow((a) => !a)}
          />
        </aside>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#262421] bg-[#161512] px-4 py-2 text-center text-[11px] text-[#7c7a74]">
        Independent chess analysis tool — not affiliated with Chess.com.
      </footer>

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImportInput={handleImportInput}
        onImportPlatformGame={handleImportPlatformGame}
      />
    </div>
  );
}

export default App;
