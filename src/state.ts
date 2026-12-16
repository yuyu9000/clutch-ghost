// Shared mutable game state. Modules cannot reassign an imported variable,
// so everything that changes and is used in more than one place lives on this object.
import type { Sim } from './main';

export type TargetKind = 'foe' | 'ally' | 'gold' | 'decoy';
export type GhostChoice = 'normal' | 'hard' | 'pro' | 'impossible' | 'booth';
export type Mode = 'attract' | 'count' | 'play' | 'end' | 'name' | 'board';

/** One scheduled target. Positions are in % of the screen, times in seconds. */
export interface Spawn {
  t: number;
  x: number;
  y: number;
  kind: TargetKind;
  life: number;
  vx: number;
  vy: number;
  spin: number;
}

/** A shot: [time, x %, y %]. */
export type Shot = [number, number, number];

/** A recorded (or bot) run that the player races against. */
export interface Ghost {
  name: string;
  pts: number[];
  final: number;
  /** Cursor path, flattened: x0, y0, x1, y1, ... */
  path: number[];
  shots: Shot[];
  aspect?: number;
  seed?: number;
  at?: number;
  impossible?: boolean;
}

export interface BoardEntry {
  n: string;
  s: number;
  pro: boolean;
  id: number;
}

export interface Effect {
  x: number;
  y: number;
  txt: string;
  a: number;
  col?: string;
  sub?: string;
  ring?: boolean;
  big?: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  col: string;
}

export interface Cloud {
  x: number;
  y: number;
  w: number;
  v: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface State {
  // screen size in CSS pixels; S = 1% of the shorter side
  W: number;
  H: number;
  S: number;
  // saved on this device
  ghosts: Ghost[];
  board: BoardEntry[];
  plays: number;
  // current target set and the ghosts built for it
  SEED: number;
  SCHED: Spawn[];
  SCHED_X: Spawn[];
  HOUSE: Ghost;
  ACE: Ghost;
  DEV: Ghost;
  IMP: Ghost;
  ghost: Ghost;
  choice: GhostChoice;
  recordAsPro: boolean;
  // sound
  ac: AudioContext | null;
  // game flow
  mode: Mode;
  modeT: number;
  idleT: number;
  sim: Sim | null;
  replay: { sim: Sim; shot: number } | null;
  fx: Effect[];
  parts: Particle[];
  shake: number;
  flash: number;
  // player input and the run being recorded
  ptr: { x: number; y: number; seen: boolean };
  path: number[];
  pathT: number;
  shotsRec: Shot[];
  lastRank: number;
  // visuals
  clouds: Cloud[];
  skyAmt: number;
  jetAmt: number;
  skyRaw: number;
  jetRaw: number;
  // start screen buttons
  pickBtns: (Rect & { c: GhostChoice })[];
  /** Booth operator button, drawn under the ghost choice. */
  opBtn: Rect | null;
  panelOpen: boolean;
}

// Placeholder until loadSet() builds the real ghosts at startup.
const noGhost: Ghost = { name: '', pts: [0], final: 0, path: [], shots: [] };

export const state: State = {
  W: 0,
  H: 0,
  S: 0,
  ghosts: [],
  board: [],
  plays: 0,
  SEED: 0,
  SCHED: [],
  SCHED_X: [],
  HOUSE: noGhost,
  ACE: noGhost,
  DEV: noGhost,
  IMP: noGhost,
  ghost: noGhost,
  choice: 'normal',
  recordAsPro: false,
  ac: null,
  mode: 'attract',
  modeT: 0,
  idleT: 0,
  sim: null,
  replay: null,
  fx: [],
  parts: [],
  shake: 0,
  flash: 0,
  ptr: { x: 50, y: 50, seen: false },
  path: [],
  pathT: 0,
  shotsRec: [],
  lastRank: -1,
  clouds: [],
  skyAmt: 0,
  jetAmt: 0,
  skyRaw: 0,
  jetRaw: 0,
  pickBtns: [],
  opBtn: null,
  panelOpen: false,
};
