import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  Hash,
  Pause,
  Play,
  Repeat,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface TransportControlsProps {
  currentPly: number;
  totalPlies: number;
  isPlaying: boolean;
  isMuted: boolean;
  showCoordinates: boolean;
  showBestMoveArrow: boolean;
  onFirst: () => void;
  onPrev: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onLast: () => void;
  onFlipBoard: () => void;
  onToggleMute: () => void;
  onToggleCoordinates: () => void;
  onToggleBestMoveArrow: () => void;
}

export const TransportControls: React.FC<TransportControlsProps> = ({
  currentPly,
  totalPlies,
  isPlaying,
  isMuted,
  showCoordinates,
  showBestMoveArrow,
  onFirst,
  onPrev,
  onTogglePlay,
  onNext,
  onLast,
  onFlipBoard,
  onToggleMute,
  onToggleCoordinates,
  onToggleBestMoveArrow,
}) => {
  const atStart = currentPly <= 0;
  const atEnd = currentPly >= totalPlies;

  return (
    <div className="border-t border-[#302e2a] bg-[#1b1a17] p-2.5">
      {/* Navigation buttons */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={onFirst}
          disabled={atStart}
          title="First move (Home)"
          aria-label="First move"
          className="flex items-center justify-center rounded-md bg-[#262421] py-2 text-[#e8e6e3] transition-colors hover:bg-[#32302b] disabled:opacity-35 disabled:hover:bg-[#262421]"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onPrev}
          disabled={atStart}
          title="Previous move (Left Arrow)"
          aria-label="Previous move"
          className="flex items-center justify-center rounded-md bg-[#262421] py-2 text-[#e8e6e3] transition-colors hover:bg-[#32302b] disabled:opacity-35 disabled:hover:bg-[#262421]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={totalPlies === 0}
          title={isPlaying ? 'Pause auto-replay' : 'Play auto-replay'}
          aria-label={isPlaying ? 'Pause auto-replay' : 'Play auto-replay'}
          className="flex items-center justify-center rounded-md bg-[#81b64c] py-2 text-[#161512] transition-colors hover:bg-[#91c75b] disabled:opacity-35"
        >
          {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={atEnd}
          title="Next move (Right Arrow)"
          aria-label="Next move"
          className="flex items-center justify-center rounded-md bg-[#262421] py-2 text-[#e8e6e3] transition-colors hover:bg-[#32302b] disabled:opacity-35 disabled:hover:bg-[#262421]"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onLast}
          disabled={atEnd}
          title="Last move (End)"
          aria-label="Last move"
          className="flex items-center justify-center rounded-md bg-[#262421] py-2 text-[#e8e6e3] transition-colors hover:bg-[#32302b] disabled:opacity-35 disabled:hover:bg-[#262421]"
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </div>

      {/* Board & Sound utility toggles */}
      <div className="mt-2 flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={onFlipBoard}
          title="Flip board"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#24221e] px-2 py-1.5 text-xs font-medium text-[#c7c5be] hover:bg-[#2f2d28] hover:text-white"
        >
          <Repeat className="h-3.5 w-3.5" />
          Flip
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          title={isMuted ? 'Unmute sounds' : 'Mute sounds'}
          className={`inline-flex items-center justify-center rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            isMuted
              ? 'bg-[#24221e] text-[#7c7a74] hover:text-white'
              : 'bg-[#24221e] text-[#c7c5be] hover:bg-[#2f2d28] hover:text-white'
          }`}
          aria-label={isMuted ? 'Unmute sounds' : 'Mute sounds'}
        >
          {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleBestMoveArrow}
          title="Toggle best-move green arrow"
          className={`inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            showBestMoveArrow
              ? 'bg-[#81b64c]/20 text-[#9bd165]'
              : 'bg-[#24221e] text-[#7c7a74] hover:text-white'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          Arrow
        </button>
        <button
          type="button"
          onClick={onToggleCoordinates}
          title="Toggle coordinate labels"
          className={`inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            showCoordinates
              ? 'bg-[#81b64c]/20 text-[#9bd165]'
              : 'bg-[#24221e] text-[#7c7a74] hover:text-white'
          }`}
        >
          <Hash className="h-3.5 w-3.5" />
          Coords
        </button>
      </div>
    </div>
  );
};
