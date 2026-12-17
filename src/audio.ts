import { state } from './state';

interface SoundEffects {
  hit(combo: number): void;
  gold(): void;
  ally(): void;
  miss(): void;
  nine(): void;
  jet(): void;
  tick(): void;
  end(): void;
}

export function tone(f: number, d = .07, type: OscillatorType = 'square', v = .05, slide = 0): void {
  if(!state.ac) return;
  const o = state.ac.createOscillator(), g = state.ac.createGain(), t = state.ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t); if(slide) o.frequency.exponentialRampToValueAtTime(f*slide, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g).connect(state.ac.destination); o.start(t); o.stop(t + d);
}

export const sfx: SoundEffects = {
  hit: c => tone(420 + Math.min(c, 24)*28, .06),
  gold: () => { tone(880, .08, 'triangle', .07); setTimeout(() => tone(1320, .14, 'triangle', .07), 70); },
  ally: () => tone(160, .25, 'sawtooth', .06, .4),
  miss: () => tone(120, .05, 'sawtooth', .025),
  nine: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, .18, 'triangle', .07), i*70)),
  jet: () => { tone(220, .6, 'sawtooth', .05, 4); [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, .16, 'square', .05), 250 + i*60)); },
  tick: () => tone(1000, .03, 'square', .03),
  end: () => { tone(660, .12); setTimeout(() => tone(990, .25), 130); }
};