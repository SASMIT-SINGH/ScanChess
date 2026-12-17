export type MoveClassification =
  | 'book'
  | 'forced'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface EngineLine {
  eval: string;
  cp: number;
  win_pct: number;
  best_move_uci: string | null;
  best_move_san: string | null;
  pv_uci: string[];
  pv_san: string[];
}

export type AnalysisMode = 'fast' | 'balanced' | 'deep';

export interface AnalysisModeConfig {
  id: AnalysisMode;
  label: string;
  depth: number;
  maxSecPerPly: number;
  description: string;
}

export const ANALYSIS_MODE_OPTIONS: AnalysisModeConfig[] = [
  { id: 'fast', label: 'Fast', depth: 14, maxSecPerPly: 0.2, description: 'Depth 14, 0.2s/move cap' },
  { id: 'balanced', label: 'Balanced', depth: 16, maxSecPerPly: 0.5, description: 'Depth 16, 0.5s/move cap' },
  { id: 'deep', label: 'Deep', depth: 18, maxSecPerPly: 1.2, description: 'Depth 18, 1.2s/move cap' },
];

export function getAnalysisModeConfig(mode: AnalysisMode): AnalysisModeConfig {
  return ANALYSIS_MODE_OPTIONS.find((opt) => opt.id === mode) ?? ANALYSIS_MODE_OPTIONS[0];
}

export interface StartedMessage {
  type: 'started';
  request_id: string | null;
  total_plies: number;
  headers: Record<string, string>;
  mode?: AnalysisMode;
  depth?: number;
  max_sec_per_ply?: number;
}

export interface PlyAnalysis {
  type: 'ply';
  request_id: string | null;
  ply: number;
  total_plies: number;
  fen: string;
  eval: string;
  cp: number;
  win_pct: number;
  top_lines: EngineLine[];
  opening_name: string | null;
  // Present for ply >= 1
  turn?: 'white' | 'black';
  move_san?: string;
  move_uci?: string;
  from_square?: string;
  to_square?: string;
  piece_moved?: string | null;
  is_capture?: boolean;
  is_check?: boolean;
  is_castle?: boolean;
  is_sacrifice?: boolean;
  classification?: MoveClassification;
  win_pct_loss?: number;
  move_accuracy?: number;
  best_move_before_uci?: string | null;
  best_move_before_san?: string | null;
  best_line_before_uci?: string[];
  best_line_before_san?: string[];
}

export type ClassificationCounts = Record<MoveClassification, number>;

export type EloSource = 'stockfish_anchored' | 'stockfish_acpl_only' | 'insufficient_moves';

export interface SideSummary {
  accuracy: number;
  acpl: number | null;
  estimated_elo: number | null;
  engine_only_elo: number | null;
  elo_source: EloSource;
  analyzed_move_count: number;
  counts: ClassificationCounts;
}

export interface SummaryMessage {
  type: 'summary';
  request_id: string | null;
  white: SideSummary;
  black: SideSummary;
  opening_name: string | null;
}

export interface ErrorMessage {
  type: 'error';
  request_id: string | null;
  message: string;
}

export type WsAnalysisMessage = StartedMessage | PlyAnalysis | SummaryMessage | ErrorMessage;

export interface FenAnalysisResponse {
  fen: string;
  eval: string;
  cp: number;
  win_pct: number;
  top_lines: EngineLine[];
}

export type ChessPlatform = 'chesscom' | 'lichess';

export interface ImportedGameSummary {
  id: string;
  platform: ChessPlatform;
  url: string;
  white_username: string;
  white_rating: number | null;
  black_username: string;
  black_rating: number | null;
  result: string;
  user_color: 'white' | 'black';
  user_outcome: 'win' | 'draw' | 'loss';
  time_class: string;
  time_control: string;
  rated: boolean;
  ended_at: string;
  opening_name: string | null;
  pgn: string;
}

export type AnalysisStatus = 'idle' | 'analyzing' | 'done' | 'error';

export interface ClassificationMeta {
  label: string;
  badge: string;
  color: string;
  bgColor: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: { label: 'Brilliant', badge: '!!', color: '#1baca6', bgColor: 'rgba(27, 172, 166, 0.16)' },
  great: { label: 'Great', badge: '!', color: '#5c8bb0', bgColor: 'rgba(92, 139, 176, 0.16)' },
  best: { label: 'Best', badge: '★', color: '#81b64c', bgColor: 'rgba(129, 182, 76, 0.16)' },
  excellent: { label: 'Excellent', badge: '✓', color: '#96bc4b', bgColor: 'rgba(150, 188, 75, 0.16)' },
  good: { label: 'Good', badge: '•', color: '#96af8b', bgColor: 'rgba(150, 175, 139, 0.14)' },
  book: { label: 'Book', badge: 'B', color: '#a88865', bgColor: 'rgba(168, 136, 101, 0.16)' },
  forced: { label: 'Forced', badge: '→', color: '#9b9a97', bgColor: 'rgba(155, 154, 151, 0.14)' },
  inaccuracy: { label: 'Inaccuracy', badge: '?!', color: '#f7c631', bgColor: 'rgba(247, 198, 49, 0.16)' },
  mistake: { label: 'Mistake', badge: '?', color: '#e6912c', bgColor: 'rgba(230, 145, 44, 0.16)' },
  miss: { label: 'Miss', badge: '×', color: '#ee6b5a', bgColor: 'rgba(238, 107, 90, 0.16)' },
  blunder: { label: 'Blunder', badge: '??', color: '#ca3431', bgColor: 'rgba(202, 52, 49, 0.18)' },
};
