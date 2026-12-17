import type { Ghost, Shot, Spawn, TargetKind } from './state';
import { CLUTCH, JET, NINE, PATH_DT, ROUND, SAMPLE } from './config';

interface SimTarget extends Spawn {
  age: number;
}

export type ShootResult =
  | { type: 'miss'; x: number; y: number }
  | { type: 'decoy' | 'ally'; x: number; y: number; pts: number }
  | { type: 'gold' | 'hit'; x: number; y: number; pts: number; combo: number };

interface DodgeEvent {
  type: 'dodge';
  x: number;
  y: number;
  pts: number;
}

export type SimEvent = ShootResult | DodgeEvent;

interface BotSkill {
  react: number;
  speed: number;
  slip: number;
  fooled?: number;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Every player faces the exact same targets, so racing a recorded ghost is fair.
export function makeSchedule(seed: number, impossible = false): Spawn[] {
  const R = rng(seed), out: Spawn[] = [];
  let t = 0.15;
  while(t < ROUND){
    const n = (t > 15 && R() < .3) ? 2 : 1;
    for(let k = 0; k < n; k++){
      const life = Math.max(0.62, 1.25 - t*0.013)*(impossible ? .85 : 1);
      const roll = R();
      let kind: TargetKind = (t > 5 && roll < .045) ? 'gold' : (roll < Math.min(.3, .1 + t*.005) ? 'ally' : 'foe');
      if(impossible && kind === 'foe' && t > 3 && R() < .2) kind = 'decoy';   // IMPOSSIBLE only
      let x: number, y: number, tries = 0;
      do { x = 9 + R()*82; y = 24 + R()*64; tries++; }
      while(tries < 15 && out.some(o => o.t + o.life > t && Math.hypot(o.x-x, (o.y-y)*.8) < 13));
      const move = t > 18 && kind !== 'gold' && R() < .35;
      const ang = R()*6.283, sp = move ? 6 + R()*6 : 0;
      out.push({t, x, y, kind, life: kind === 'gold' ? life*.75 : life, vx: Math.cos(ang)*sp, vy: Math.sin(ang)*sp, spin: R()*6.28});
    }
    t += Math.max(0.33, 0.7 - t*0.008);
  }
  return out;
}

// ================= simulation (shared by player, attract replay and house ghost) =================
export class Sim {
  sched: Spawn[];
  i: number;
  t: number;
  targets: SimTarget[];
  score: number;
  combo: number;
  best: number;
  hits: number;
  shots: number;
  ally: number;
  missed: number;
  react: number[];
  pts: number[];
  next: number;
  nineT: number;
  nines: number;
  jetT: number;
  jets: number;
  dodged: number;
  events: SimEvent[];

  constructor(sched: Spawn[]) {
    this.sched = sched;
    this.i = 0;
    this.t = 0;
    this.targets = [];
    this.score = 0;
    this.combo = 0;
    this.best = 0;
    this.hits = 0;
    this.shots = 0;
    this.ally = 0;
    this.missed = 0;
    this.react = [];
    this.pts = [0];
    this.next = SAMPLE;
    this.nineT = 0;
    this.nines = 0;
    this.jetT = 0;
    this.jets = 0;
    this.dodged = 0;
    this.events = [];
  }

  get mult(): number {
    let m = Math.min(3, 1 + Math.floor(this.combo/5)*0.5);
    if(this.combo >= JET) m *= 3; else if(this.combo >= NINE) m *= 2;
    if(this.t >= ROUND - CLUTCH) m *= 2;
    return m;
  }

  get cloud9(): boolean { return this.combo >= NINE; }
  get jet(): boolean { return this.combo >= JET; }

  step(dt: number): void {
    this.t += dt;
    while(this.i < this.sched.length && this.sched[this.i].t <= this.t){
      const s = this.sched[this.i++]; this.targets.push({...s, age: this.t - s.t});
    }
    for(const o of this.targets){
      o.age += dt; o.x += o.vx*dt; o.y += o.vy*dt;
      if(o.x < 7 || o.x > 93) o.vx *= -1; if(o.y < 22 || o.y > 92) o.vy *= -1;
    }
    for(let k = this.targets.length - 1; k >= 0; k--){
      const o = this.targets[k];
      if(o.age >= o.life){ this.targets.splice(k, 1);
        if(o.kind === 'foe'){ this.breakCombo(); this.missed++; }
        if(o.kind === 'decoy'){ this.score += 150; this.dodged++; this.events.push({type:'dodge', x:o.x, y:o.y, pts:150}); } }
    }
    if(this.cloud9) this.nineT += dt; else this.nineT = 0;
    if(this.jet) this.jetT += dt; else this.jetT = 0;
    while(this.t >= this.next && this.next <= ROUND + 1e-6){ this.pts.push(this.score); this.next += SAMPLE; }
  }

  breakCombo(): void { this.combo = 0; }

  // x,y in % of screen; aspect = W/H so the hit area is round on screen
  shoot(x: number, y: number, aspect: number): ShootResult {
    this.shots++;
    let hit: SimTarget | null = null, hd = 1e9;
    for(const o of this.targets){
      const d = Math.hypot((o.x - x)*aspect, o.y - y);
      if(d < rad(o)*1.2 && d < hd){ hit = o; hd = d; }
    }
    if(!hit){ this.breakCombo(); return {type:'miss', x, y}; }
    this.targets.splice(this.targets.indexOf(hit), 1);
    if(hit.kind === 'decoy'){ this.breakCombo(); this.score = Math.max(0, this.score - 200); return {type:'decoy', x:hit.x, y:hit.y, pts:-200}; }
    if(hit.kind === 'ally'){ this.ally++; this.breakCombo(); this.score = Math.max(0, this.score - 150); return {type:'ally', x:hit.x, y:hit.y, pts:-150}; }
    this.hits++; this.combo++; this.best = Math.max(this.best, this.combo); this.react.push(hit.age);
    if(this.combo === NINE) this.nines++;
    if(this.combo === JET) this.jets++;
    const speed = 1 - hit.age/hit.life;
    const base = hit.kind === 'gold' ? 400 : 60 + 60*speed;
    const pts = Math.round(base * this.mult);
    this.score += pts;
    return {type: hit.kind === 'gold' ? 'gold' : 'hit', x:hit.x, y:hit.y, pts, combo:this.combo};
  }
}

export function rad(o: SimTarget): number {
  const base = o.kind === 'ally' ? 6.4 : o.kind === 'gold' ? 4.2 : 5.8;
  return base - Math.min(1.6, o.t*0.03);
}

// ================= house ghost: a bot plays the schedule once =================
export function botRun(sched: Spawn[], seed: number, skill: BotSkill): Ghost {
  const botSkill = {fooled: 0, ...skill};
  const R = rng(seed), sim = new Sim(sched), path: number[] = [], shots: Shot[] = [];
  let x = 50, y = 55, aim: SimTarget | null = null, wait = .2, pathT = 0;
  const dt = 1/60, aspect = 16/9;
  while(sim.t < ROUND){
    sim.step(dt);
    wait -= dt;
    if(!aim && wait <= 0){
      const pick = sim.targets.filter(o => o.kind !== 'ally' && (o.kind !== 'decoy' || R() < botSkill.fooled) && o.age > skill.react + R()*.12);
      if(pick.length) aim = pick.sort((a,b) => Number(b.kind === 'gold') - Number(a.kind === 'gold') || Math.hypot((a.x-x)*aspect, a.y-y) - Math.hypot((b.x-x)*aspect, b.y-y))[0];
    }
    if(aim){
      if(!sim.targets.includes(aim)){ aim = null; }
      else {
        const dx = (aim.x - x)*aspect, dy = aim.y - y, dist = Math.hypot(dx, dy), stepLen = Math.min(dist, skill.speed*dt);
        if(dist > 0){ x += dx/dist*stepLen/aspect; y += dy/dist*stepLen; }
        if(dist < 1.5){
          const off = R() < skill.slip ? 9 : 0;
          sim.shoot(x + off, y, aspect);
          const shot: Shot = [+sim.t.toFixed(2), +(x+off).toFixed(1), +y.toFixed(1)];
          shots.push(shot);
          aim = null; wait = .05 + R()*.08;
        }
      }
    }
    pathT += dt; if(pathT >= PATH_DT){ pathT -= PATH_DT; path.push(+x.toFixed(1), +y.toFixed(1)); }
  }
  return {name:'HOUSE', pts: sim.pts, final: sim.score, path, shots};
}