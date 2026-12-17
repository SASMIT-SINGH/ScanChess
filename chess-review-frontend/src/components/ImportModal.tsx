import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  Globe,
  Loader2,
  Play,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../config';
import { SAMPLE_GAMES } from '../data/sampleGames';
import type { ChessPlatform, ImportedGameSummary } from '../types/analysis';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportInput: (pgnOrFen: string) => string | null;
  onImportPlatformGame: (game: ImportedGameSummary) => string | null;
}

type ModalTab = 'paste' | 'platform';
type TimeFilter = 'all' | 'rapid' | 'blitz' | 'bullet' | 'daily-classical';

const STORAGE_USERNAME_KEY = 'chess_review_last_username';
const STORAGE_PLATFORM_KEY = 'chess_review_last_platform';

const GAME_COUNT_OPTIONS = [10, 20, 50] as const;

const TIME_FILTERS: Array<{ id: TimeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'daily-classical', label: 'Daily / Classical' },
];

function matchesTimeFilter(timeClass: string, filter: TimeFilter): boolean {
  if (filter === 'all') return true;
  const tc = timeClass.toLowerCase();
  if (filter === 'bullet') return tc === 'bullet' || tc === 'ultrabullet';
  if (filter === 'daily-classical') {
    return tc === 'daily' || tc === 'classical' || tc === 'correspondence';
  }
  return tc === filter;
}

function formatEndedAt(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onImportInput,
  onImportPlatformGame,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('paste');
  const [text, setText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);

  // Platform import state
  const [platform, setPlatform] = useState<ChessPlatform>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PLATFORM_KEY);
      return saved === 'lichess' ? 'lichess' : 'chesscom';
    } catch {
      return 'chesscom';
    }
  });
  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_USERNAME_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [limit, setLimit] = useState<number>(20);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [hasFetched, setHasFetched] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [games, setGames] = useState<ImportedGameSummary[]>([]);

  useEffect(() => {
    if (!isOpen) {
      setPasteError(null);
    }
  }, [isOpen]);

  const filteredGames = useMemo(
    () => games.filter((g) => matchesTimeFilter(g.time_class, timeFilter)),
    [games, timeFilter],
  );

  if (!isOpen) return null;

  const handleLoadPaste = () => {
    const err = onImportInput(text);
    if (err) {
      setPasteError(err);
      return;
    }
    setPasteError(null);
    onClose();
  };

  const handleLoadSample = (pgn: string) => {
    const err = onImportInput(pgn);
    if (err) {
      setPasteError(err);
      return;
    }
    setPasteError(null);
    onClose();
  };

  const handlePlatformChange = (nextPlatform: ChessPlatform) => {
    setPlatform(nextPlatform);
    setFetchError(null);
    try {
      localStorage.setItem(STORAGE_PLATFORM_KEY, nextPlatform);
    } catch {
      // Ignore storage errors
    }
  };

  const handleFetchGames = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser) {
      setFetchError('Please enter a username.');
      return;
    }

    try {
      localStorage.setItem(STORAGE_USERNAME_KEY, cleanUser);
      localStorage.setItem(STORAGE_PLATFORM_KEY, platform);
    } catch {
      // Ignore storage errors
    }

    setIsFetching(true);
    setFetchError(null);
    setHasFetched(false);

    try {
      const endpoint =
        platform === 'chesscom'
          ? `${API_BASE_URL}/api/games/chesscom/${encodeURIComponent(cleanUser)}?limit=${limit}`
          : `${API_BASE_URL}/api/games/lichess/${encodeURIComponent(cleanUser)}?limit=${limit}`;

      const resp = await fetch(endpoint);
      if (!resp.ok) {
        const platformLabel = platform === 'chesscom' ? 'Chess.com' : 'Lichess';
        if (resp.status === 404) {
          throw new Error(
            `Username "${cleanUser}" was not found on ${platformLabel}. Please check the spelling and try again.`,
          );
        }
        if (resp.status === 429) {
          throw new Error(
            platform === 'lichess'
              ? 'Rate limited by Lichess (HTTP 429). Please wait 1 minute before retrying.'
              : 'Rate limited by Chess.com (HTTP 429). Please wait a moment before retrying.',
          );
        }
        let detail = `Failed to fetch games (HTTP ${resp.status}).`;
        try {
          const payload = (await resp.json()) as { detail?: string };
          if (payload?.detail) detail = payload.detail;
        } catch {
          // Ignore non-JSON error bodies
        }
        throw new Error(detail);
      }

      const data = (await resp.json()) as ImportedGameSummary[];
      setGames(data);
      setHasFetched(true);
      setTimeFilter('all');
    } catch (err) {
      setGames([]);
      setHasFetched(true);
      setFetchError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the backend proxy. Ensure FastAPI is running.',
      );
    } finally {
      setIsFetching(false);
    }
  };

  const handleSelectPlatformGame = (game: ImportedGameSummary) => {
    const err = onImportPlatformGame(game);
    if (err) {
      setFetchError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#3a3833] bg-[#21201d] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#302e2a] px-5 py-3.5">
          <h2 id="import-modal-title" className="text-base font-bold text-[#f0eee9]">
            Import Chess Game
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#9e9c96] hover:bg-[#2c2a26] hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#302e2a] bg-[#1a1916] px-5">
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === 'paste'
                ? 'border-[#81b64c] text-[#f0eee9]'
                : 'border-transparent text-[#8d8b85] hover:text-[#d6d4ce]'
            }`}
          >
            <Upload className="h-4 w-4" />
            Paste PGN / FEN
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('platform')}
            className={`flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === 'platform'
                ? 'border-[#81b64c] text-[#f0eee9]'
                : 'border-transparent text-[#8d8b85] hover:text-[#d6d4ce]'
            }`}
          >
            <Globe className="h-4 w-4" />
            Import from Platform
          </button>
        </div>

        {/* Body */}
        {activeTab === 'paste' ? (
          <div className="space-y-4 overflow-y-auto p-5">
            <div>
              <label
                htmlFor="pgn-fen-input"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#9e9c96]"
              >
                PGN or FEN
              </label>
              <textarea
                id="pgn-fen-input"
                rows={6}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (pasteError) setPasteError(null);
                }}
                placeholder="Paste PGN moves (e.g. 1. e4 e5 2. Nf3 Nc6 ...) or a FEN string"
                className="w-full rounded-lg border border-[#3a3833] bg-[#161512] p-3 font-mono text-xs text-[#f0eee9] placeholder-[#6b6963] focus:border-[#81b64c] focus:outline-none"
              />
              {pasteError ? (
                <p className="mt-1.5 text-xs font-medium text-[#ee6b5a]">{pasteError}</p>
              ) : null}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleLoadPaste}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#81b64c] px-4 py-2 text-sm font-bold text-[#161512] hover:bg-[#91c75b]"
              >
                Load Game
              </button>
            </div>

            <div className="border-t border-[#302e2a] pt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#9e9c96]">
                Classic Master Games (One-Click Test)
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SAMPLE_GAMES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleLoadSample(sample.pgn)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#34322d] bg-[#1a1916] p-3 text-left transition-colors hover:border-[#81b64c]/60 hover:bg-[#24221e]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-[#f0eee9]">
                        {sample.title}
                      </div>
                      <div className="truncate text-[11px] text-[#9e9c96]">{sample.subtitle}</div>
                    </div>
                    <Play className="h-4 w-4 shrink-0 text-[#81b64c]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3.5 overflow-hidden p-5">
            {/* Search & Controls Form */}
            <form onSubmit={(e) => void handleFetchGames(e)} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Platform Toggle */}
                <div className="inline-flex rounded-lg border border-[#34322d] bg-[#161512] p-0.5">
                  <button
                    type="button"
                    onClick={() => handlePlatformChange('chesscom')}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                      platform === 'chesscom'
                        ? 'bg-[#81b64c] text-[#161512]'
                        : 'text-[#b5b3ad] hover:text-white'
                    }`}
                  >
                    Chess.com
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlatformChange('lichess')}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                      platform === 'lichess'
                        ? 'bg-[#81b64c] text-[#161512]'
                        : 'text-[#b5b3ad] hover:text-white'
                    }`}
                  >
                    Lichess
                  </button>
                </div>

                {/* Game Count Selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-[#9e9c96]">Games</span>
                  <div className="inline-flex rounded-lg border border-[#34322d] bg-[#161512] p-0.5">
                    {GAME_COUNT_OPTIONS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setLimit(count)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          limit === count
                            ? 'bg-[#34322d] text-[#f0eee9]'
                            : 'text-[#9e9c96] hover:text-white'
                        }`}
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Username Input + Fetch Button */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7c7a74]" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (fetchError) setFetchError(null);
                    }}
                    placeholder={
                      platform === 'chesscom' ? 'Chess.com username' : 'Lichess username'
                    }
                    aria-label="Platform username"
                    className="w-full rounded-lg border border-[#3a3833] bg-[#161512] py-2 pr-3 pl-9 text-sm text-[#f0eee9] placeholder-[#6b6963] focus:border-[#81b64c] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isFetching}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#81b64c] px-4 py-2 text-sm font-bold text-[#161512] transition-colors hover:bg-[#91c75b] disabled:opacity-55"
                >
                  {isFetching ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Fetching...
                    </>
                  ) : (
                    'Fetch Games'
                  )}
                </button>
              </div>
            </form>

            {/* Time Control Filter Chips */}
            {games.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {TIME_FILTERS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setTimeFilter(chip.id)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                      timeFilter === chip.id
                        ? 'bg-[#81b64c]/25 text-[#9bd165] ring-1 ring-[#81b64c]/60'
                        : 'bg-[#1a1916] text-[#9e9c96] hover:bg-[#2a2824] hover:text-[#e8e6e3]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Inline Error Banner */}
            {fetchError ? (
              <div className="flex items-start gap-2 rounded-lg border border-[#ca3431]/50 bg-[#ca3431]/12 px-3 py-2.5 text-xs text-[#f6bdbb]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ee6b5a]" />
                <span>{fetchError}</span>
              </div>
            ) : null}

            {/* Results Area */}
            <div className="max-h-[320px] min-h-[160px] space-y-2 overflow-y-auto pr-1">
              {isFetching ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-lg border border-[#302e2a] bg-[#1a1916] p-3"
                  >
                    <div className="h-3.5 w-2/3 rounded bg-[#2c2a26]" />
                    <div className="mt-2.5 h-3 w-1/2 rounded bg-[#262420]" />
                  </div>
                ))
              ) : filteredGames.length > 0 ? (
                filteredGames.map((game) => {
                  const outcomeStyles =
                    game.user_outcome === 'win'
                      ? 'bg-[#81b64c]/20 text-[#9bd165] border-[#81b64c]/40'
                      : game.user_outcome === 'loss'
                        ? 'bg-[#ca3431]/20 text-[#f4a4a2] border-[#ca3431]/40'
                        : 'bg-[#3c3a35]/50 text-[#d6d4ce] border-[#57544d]';

                  const outcomeLabel =
                    game.user_outcome === 'win'
                      ? 'Win'
                      : game.user_outcome === 'loss'
                        ? 'Loss'
                        : 'Draw';

                  return (
                    <button
                      key={`${game.platform}-${game.id}`}
                      type="button"
                      onClick={() => handleSelectPlatformGame(game)}
                      className="flex w-full flex-col gap-1.5 rounded-lg border border-[#34322d] bg-[#1a1916] p-3 text-left transition-colors hover:border-[#81b64c]/70 hover:bg-[#25231f]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                              game.user_color === 'white'
                                ? 'bg-[#81b64c]/15 font-bold text-[#f0eee9] ring-1 ring-[#81b64c]/40'
                                : 'font-medium text-[#c7c5be]'
                            }`}
                          >
                            <span className="h-2.5 w-2.5 rounded-xs border border-[#b8b5ad] bg-[#f0eee9]" />
                            {game.white_username}
                            {game.white_rating ? (
                              <span className="text-[#9e9c96]">({game.white_rating})</span>
                            ) : null}
                          </span>
                          <span className="text-[#7c7a74]">vs</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                              game.user_color === 'black'
                                ? 'bg-[#81b64c]/15 font-bold text-[#f0eee9] ring-1 ring-[#81b64c]/40'
                                : 'font-medium text-[#c7c5be]'
                            }`}
                          >
                            <span className="h-2.5 w-2.5 rounded-xs border border-[#615e56] bg-[#2a2825]" />
                            {game.black_username}
                            {game.black_rating ? (
                              <span className="text-[#9e9c96]">({game.black_rating})</span>
                            ) : null}
                          </span>
                        </div>

                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-bold ${outcomeStyles}`}
                        >
                          {outcomeLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9e9c96]">
                        <span className="inline-flex items-center gap-1 capitalize">
                          <Clock className="h-3 w-3" />
                          {game.time_class}
                          {game.time_control ? ` (${game.time_control})` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {formatEndedAt(game.ended_at)}
                        </span>
                        {game.opening_name ? (
                          <span className="truncate text-[#b5b3ad]">{game.opening_name}</span>
                        ) : null}
                      </div>
                    </button>
                  );
                })
              ) : hasFetched && !fetchError ? (
                <div className="flex h-36 items-center justify-center rounded-lg border border-[#2e2c27] bg-[#1a1916] text-xs text-[#8d8b85]">
                  No recent standard games found.
                </div>
              ) : !fetchError ? (
                <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-[#34322d] bg-[#181714] px-4 text-center text-xs text-[#8d8b85]">
                  Enter a Chess.com or Lichess username and click Fetch Games to load recent standard
                  matches.
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
