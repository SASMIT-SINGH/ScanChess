export type SoundKind = 'move' | 'capture' | 'check' | 'castle';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0,
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

export function playChessSound(kind: SoundKind, muted = false): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (kind) {
    case 'move':
      playTone(ctx, 220, 130, 0.065, 'triangle', 0.16);
      break;
    case 'capture':
      playTone(ctx, 320, 110, 0.085, 'sawtooth', 0.16);
      playTone(ctx, 180, 90, 0.06, 'triangle', 0.14, 0.01);
      break;
    case 'castle':
      playTone(ctx, 240, 140, 0.06, 'triangle', 0.15);
      playTone(ctx, 280, 160, 0.06, 'triangle', 0.15, 0.075);
      break;
    case 'check':
      playTone(ctx, 560, 420, 0.11, 'sine', 0.18);
      playTone(ctx, 740, 520, 0.09, 'triangle', 0.1, 0.02);
      break;
  }
}
