import devRun from './data/devRun.json';
import { PATH_DT, ROUND } from './config';
import { Sim, botRun, makeSchedule } from './sim';
import { state } from './state';
import type { BoardEntry, Ghost, GhostChoice, Shot, Spawn } from './state';

interface DeveloperRun {
  aspect: number;
  final: number;
  pts: number[];
  shots: Shot[];
}

// ================= storage =================
export const store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem('cg2_' + k);
      if (!v) return d;
      const parsed: unknown = JSON.parse(v);
      return parsed as T;
    } catch {
      return d;
    }
  },
  set<T>(k: string, v: T): void {
    try {
      localStorage.setItem('cg2_' + k, JSON.stringify(v));
    } catch {
      // Storage may be unavailable in private browsing or when full.
    }
  }
};

// Booth state. Pro ghosts are tied to a target set (seed): a ghost only races on the targets it was recorded on.
state.ghosts = store.get<Ghost[]>('ghosts', []);          // [{name, seed, pts, final, path, shots, at}]
state.board = store.get<BoardEntry[]>('board', []);
state.plays = store.get<number>('plays', 0);
// Three built-in ghosts: NORMAL (house bot), HARD (a sharper bot) and PRO, the developer's own
// recorded run on a phone (taps only, so the score and cursor are rebuilt by replaying them).
const DEV_RUN: DeveloperRun = devRun as unknown as DeveloperRun;

export function replayRun(shots: Shot[], aspect: number, name: string): Ghost {
  const sim = new Sim(state.SCHED), path: number[] = [];
  let k = 0, x = 50, y = 55, pathT = 0;
  while(sim.t < ROUND){
    sim.step(1/60);
    while(k < shots.length && shots[k][0] <= sim.t){ const s = shots[k++]; x = s[1]; y = s[2]; sim.shoot(x, y, aspect); }
    pathT += 1/60; if(pathT >= PATH_DT){ pathT -= PATH_DT; path.push(x, y); }
  }
  return {name, pts: sim.pts, final: sim.score, path, shots, aspect};
}

export function boothGhost(): Ghost | null {
  const a = store.get<number | null>('active', null);
  return state.ghosts.find(g => g.seed === state.SEED && g.at === a) || null;
}

export function ghostFor(c: GhostChoice): Ghost {
  return c === 'hard' ? state.ACE : c === 'pro' ? state.DEV : c === 'impossible' ? state.IMP : c === 'booth' ? (boothGhost() || state.DEV) : state.HOUSE;
}

export const schedOf = (g: Ghost | null): Spawn[] => g && g.impossible ? state.SCHED_X : state.SCHED;

function loadSet(seed: number): void {
  state.SEED = seed; store.set('seed', seed);
  state.SCHED = makeSchedule(seed); state.SCHED_X = makeSchedule(seed, true);
  state.HOUSE = botRun(state.SCHED, 77, {react:.4, speed:230, slip:.12});
  state.ACE = {...botRun(state.SCHED, 91, {react:.3, speed:330, slip:.04}), name:'ACE'};
  // IMPOSSIBLE: faster targets plus decoys; its ghost is a strong bot run, high but beatable
  state.IMP = {...botRun(state.SCHED_X, 34, {react:.2, speed:500, slip:.03, fooled:.006}), name:'AI', impossible:true};
  // the recorded score line is kept as played; the replay only rebuilds the cursor path
  state.DEV = seed === 9009 ? {...replayRun(DEV_RUN.shots, DEV_RUN.aspect, 'DEV'), pts: DEV_RUN.pts, final: DEV_RUN.final} : state.ACE;
  state.ghost = ghostFor(state.choice);
}

loadSet(store.get<number>('seed', 9009));