import { getProfile } from '../state/session';

/** Tiny synthesised sound effects (no audio files) plus haptics. */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!getProfile().sound) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a user gesture so browsers allow audio later. */
export function unlockAudio() {
  audio();
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const sfx = {
  chip() {
    tone(1800, 0.05, 'triangle', 0.08);
    tone(2600, 0.04, 'sine', 0.04, 0.015);
  },
  tick() {
    tone(3200, 0.015, 'square', 0.015);
  },
  win() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.09, i * 0.09));
  },
  lose() {
    tone(196, 0.3, 'sine', 0.06);
  },
  close() {
    tone(880, 0.12, 'sine', 0.06);
    tone(660, 0.18, 'sine', 0.06, 0.12);
  },
};

export function haptic(pattern: number | number[]) {
  if (!getProfile().haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
