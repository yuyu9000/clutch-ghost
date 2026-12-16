// @ts-nocheck
import devRun from './data/devRun.json';
import { state } from './state';

// ################################################################
// SECTION: SETUP
// stays in src/main.ts
// ################################################################
// ================= setup =================
const cv = document.getElementById('c'), cx = cv.getContext('2d');
const nameEl = document.getElementById('name');
function resize(){
  const d = Math.min(window.devicePixelRatio || 1, 2);
  state.W = innerWidth; state.H = innerHeight; state.S = Math.min(state.W, state.H) / 100;
  cv.width = state.W*d; cv.height = state.H*d; cx.setTransform(d,0,0,d,0,0);
  state.clouds = makeClouds();
}

// ################################################################
// SECTION: CONSTANTS
// planned: src/config.ts
// ################################################################
const BIG = 3.4, ROUND = 45, SAMPLE = 0.25, PATH_DT = 0.05, CLUTCH = 10, NINE = 9, JET = 20;
const C = {bg:'#08121c', bg2:'#0e2235', grid:'rgba(124,199,255,.07)', ink:'#eaf5ff', sky:'#7cc7ff', foe:'#ff7a45',
           ally:'#5be3a6', decoy:'#ff4fd8', dim:'#6f88a0', gold:'#ffd166', red:'#ff4d6d', cloud:'#cfe9ff'};

// ################################################################
// SECTION: FONTS
// stays in src/main.ts for now
// ################################################################
// small text is boosted so it reads from a few steps away at a booth
const big = px => px < state.S*3.5 ? px*1.3 : px;
const HEAD = px => `700 ${big(px)}px "Chakra Petch", "Trebuchet MS", sans-serif`;
const MONO = (px, w=700) => `${w} ${big(px)}px "JetBrains Mono", "Courier New", monospace`;

// ################################################################
// SECTION: SIMULATION
// planned: src/sim.ts (seeded randomness, schedule, Sim, rad, botRun)
// ################################################################
// ================= seeded randomness =================
function rng(seed){ let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Every player faces the exact same targets, so racing a recorded ghost is fair.
function makeSchedule(seed, impossible){
  const R = rng(seed), out = [];
  let t = 0.15;
  while(t < ROUND){
    const n = (t > 15 && R() < .3) ? 2 : 1;
    for(let k = 0; k < n; k++){
      const life = Math.max(0.62, 1.25 - t*0.013)*(impossible ? .85 : 1);
      const roll = R();
      let kind = (t > 5 && roll < .045) ? 'gold' : (roll < Math.min(.3, .1 + t*.005) ? 'ally' : 'foe');
      if(impossible && kind === 'foe' && t > 3 && R() < .2) kind = 'decoy';   // IMPOSSIBLE only
      let x, y, tries = 0;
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
  constructor(sched){
    Object.assign(this, {sched, i:0, t:0, targets:[], score:0, combo:0, best:0, hits:0, shots:0, ally:0,
      missed:0, react:[], pts:[0], next:SAMPLE, nineT:0, nines:0, jetT:0, jets:0, dodged:0, events:[]});
  }
  get mult(){ let m = Math.min(3, 1 + Math.floor(this.combo/5)*0.5); if(this.combo >= JET) m *= 3; else if(this.combo >= NINE) m *= 2; if(this.t >= ROUND - CLUTCH) m *= 2; return m; }
  get cloud9(){ return this.combo >= NINE; }
  get jet(){ return this.combo >= JET; }
  step(dt){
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
  breakCombo(){ this.combo = 0; }
  // x,y in % of screen; aspect = W/H so the hit area is round on screen
  shoot(x, y, aspect){
    this.shots++;
    let hit = null, hd = 1e9;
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
function rad(o){ const base = o.kind === 'ally' ? 6.4 : o.kind === 'gold' ? 4.2 : 5.8; return base - Math.min(1.6, o.t*0.03); }

// ================= house ghost: a bot plays the schedule once =================
function botRun(sched, seed, skill){
  skill = {fooled: 0, ...skill};
  const R = rng(seed), sim = new Sim(sched), path = [], shots = [];
  let x = 50, y = 55, aim = null, wait = .2, pathT = 0;
  const dt = 1/60, aspect = 16/9;
  while(sim.t < ROUND){
    sim.step(dt);
    wait -= dt;
    if(!aim && wait <= 0){
      const pick = sim.targets.filter(o => o.kind !== 'ally' && (o.kind !== 'decoy' || R() < skill.fooled) && o.age > skill.react + R()*.12);
      if(pick.length) aim = pick.sort((a,b) => (b.kind === 'gold') - (a.kind === 'gold') || Math.hypot((a.x-x)*aspect, a.y-y) - Math.hypot((b.x-x)*aspect, b.y-y))[0];
    }
    if(aim){
      if(!sim.targets.includes(aim)){ aim = null; }
      else {
        const dx = (aim.x - x)*aspect, dy = aim.y - y, dist = Math.hypot(dx, dy), stepLen = Math.min(dist, skill.speed*dt);
        if(dist > 0){ x += dx/dist*stepLen/aspect; y += dy/dist*stepLen; }
        if(dist < 1.5){
          const off = R() < skill.slip ? 9 : 0;
          sim.shoot(x + off, y, aspect); shots.push([+sim.t.toFixed(2), +(x+off).toFixed(1), +y.toFixed(1)]);
          aim = null; wait = .05 + R()*.08;
        }
      }
    }
    pathT += dt; if(pathT >= PATH_DT){ pathT -= PATH_DT; path.push(+x.toFixed(1), +y.toFixed(1)); }
  }
  return {name:'HOUSE', pts: sim.pts, final: sim.score, path, shots};
}

// ################################################################
// SECTION: GHOSTS
// planned: src/ghosts.ts (storage, built-in and recorded ghosts, target sets)
// ################################################################
// ================= storage =================
const store = {
  get(k, d){ try{ const v = localStorage.getItem('cg2_'+k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem('cg2_'+k, JSON.stringify(v)); }catch(e){} }
};
// Booth state. Pro ghosts are tied to a target set (seed): a ghost only races on the targets it was recorded on.
state.ghosts = store.get('ghosts', []);          // [{name, seed, pts, final, path, shots, at}]
state.board = store.get('board', []);
state.plays = store.get('plays', 0);
// Three built-in ghosts: NORMAL (house bot), HARD (a sharper bot) and PRO, the developer's own
// recorded run on a phone (taps only, so the score and cursor are rebuilt by replaying them).
const DEV_RUN = devRun;
function replayRun(shots, aspect, name){
  const sim = new Sim(state.SCHED), path = []; let k = 0, x = 50, y = 55, pathT = 0;
  while(sim.t < ROUND){
    sim.step(1/60);
    while(k < shots.length && shots[k][0] <= sim.t){ const s = shots[k++]; x = s[1]; y = s[2]; sim.shoot(x, y, aspect); }
    pathT += 1/60; if(pathT >= PATH_DT){ pathT -= PATH_DT; path.push(x, y); }
  }
  return {name, pts: sim.pts, final: sim.score, path, shots, aspect};
}
function boothGhost(){ const a = store.get('active', null); return state.ghosts.find(g => g.seed === state.SEED && g.at === a) || null; }
function ghostFor(c){ return c === 'hard' ? state.ACE : c === 'pro' ? state.DEV : c === 'impossible' ? state.IMP : c === 'booth' ? (boothGhost() || state.DEV) : state.HOUSE; }
const schedOf = g => g && g.impossible ? state.SCHED_X : state.SCHED;
function loadSet(seed){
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
loadSet(store.get('seed', 9009));

// ################################################################
// SECTION: AUDIO
// planned: src/audio.ts
// ################################################################
// ================= sound =================
function tone(f, d=.07, type='square', v=.05, slide=0){
  if(!state.ac) return;
  const o = state.ac.createOscillator(), g = state.ac.createGain(), t = state.ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t); if(slide) o.frequency.exponentialRampToValueAtTime(f*slide, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g).connect(state.ac.destination); o.start(t); o.stop(t + d);
}
const sfx = {
  hit: c => tone(420 + Math.min(c, 24)*28, .06),
  gold: () => { tone(880, .08, 'triangle', .07); setTimeout(() => tone(1320, .14, 'triangle', .07), 70); },
  ally: () => tone(160, .25, 'sawtooth', .06, .4),
  miss: () => tone(120, .05, 'sawtooth', .025),
  nine: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, .18, 'triangle', .07), i*70)),
  jet: () => { tone(220, .6, 'sawtooth', .05, 4); [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, .16, 'square', .05), 250 + i*60)); },
  tick: () => tone(1000, .03, 'square', .03),
  end: () => { tone(660, .12); setTimeout(() => tone(990, .25), 130); }
};

// ################################################################
// SECTION: GAME FLOW
// stays in src/main.ts (modes, effects, input, update)
// ################################################################
// ================= state =================
function setMode(m){ state.mode = m; state.modeT = 0; }
function start(c){
  if(c){ state.choice = c; state.ghost = ghostFor(c); }
  if(!state.ac){ try{ state.ac = new (window.AudioContext || window.webkitAudioContext)(); }catch(e){} }
  state.sim = new Sim(schedOf(state.ghost)); state.fx = []; state.parts = []; state.path = []; state.shotsRec = []; state.pathT = 0; setMode('count');
}
function startReplay(){ state.replay = {sim: new Sim(schedOf(state.ghost)), shot: 0}; }
startReplay();

// ================= effects =================
function onResult(r, quiet){
  const X = r.x*state.W/100, Y = r.y*state.H/100;
  if(r.type === 'miss'){ state.fx.push({x:r.x, y:r.y, txt:'miss', col:C.dim, a:0}); if(!quiet) sfx.miss(); return; }
  if(r.type === 'dodge'){ state.fx.push({x:r.x, y:r.y, txt:'+150 dodged', col:C.decoy, a:0}); if(!quiet) tone(700, .08, 'triangle', .05); return; }
  if(r.type === 'decoy'){ state.fx.push({x:r.x, y:r.y, txt:'-200  DECOY', col:C.decoy, a:0}); if(!quiet){ sfx.ally(); state.shake = .3; } return; }
  if(r.type === 'ally'){ state.fx.push({x:r.x, y:r.y, txt:'-150  TEAMMATE', col:C.ally, a:0}); if(!quiet){ sfx.ally(); state.shake = .3; } return; }
  const col = r.type === 'gold' ? C.gold : (r.combo >= NINE ? C.cloud : C.foe);
  for(let k = 0; k < (r.type === 'gold' ? 26 : 12); k++){
    const a = Math.random()*6.283, v = state.S*(20 + Math.random()*40);
    state.parts.push({x:X, y:Y, vx:Math.cos(a)*v, vy:Math.sin(a)*v, a:0, col});
  }
  state.fx.push({x:r.x, y:r.y, txt:'+' + r.pts, col: r.type === 'gold' ? C.gold : C.ink, a:0, ring:true});
  if(quiet) return;
  if(r.type === 'gold') sfx.gold(); else sfx.hit(r.combo);
  if(r.combo === NINE){ sfx.nine(); state.flash = .25; state.fx.push({x:50, y:50, txt:'CLOUD 9', sub:"you're on cloud nine  ·  double points", a:0, big:true}); }
  if(r.combo === JET){ sfx.jet(); state.flash = .25; state.shake = .35; state.fx.push({x:50, y:50, txt:'JET STREAM', sub:'riding the jet stream  ·  triple points', a:0, big:true}); }
}

// ================= input =================
function toPct(e){ const p = e.touches ? e.touches[0] : e; return [p.clientX/state.W*100, p.clientY/state.H*100]; }
let holdT = null;
function down(e){
  if(state.mode === 'name' || state.panelOpen) return;
  const [hx, hy] = toPct(e);
  if(hx < 6 && hy < 8 && state.mode !== 'play'){ holdT = setTimeout(openPanel, 2500); }
  e.preventDefault(); state.idleT = 0;
  const [x, y] = toPct(e); state.ptr.x = x; state.ptr.y = y; state.ptr.seen = true;
  if(state.mode === 'attract' && state.opBtn){ const X = hx*state.W/100, Y = hy*state.H/100; if(X > state.opBtn.x && X < state.opBtn.x + state.opBtn.w && Y > state.opBtn.y && Y < state.opBtn.y + state.opBtn.h){ openPanel(); return; } }
  if(state.mode === 'board'){ setMode('attract'); return; }
  if(state.mode === 'attract'){
    const X = x*state.W/100, Y = y*state.H/100;
    const b = state.pickBtns.find(b => X > b.x && X < b.x + b.w && Y > b.y && Y < b.y + b.h);
    if(b){ start(b.c); }
    return;
  }
  if(state.mode === 'play'){ const r = state.sim.shoot(x, y, state.W/state.H); state.shotsRec.push([+state.sim.t.toFixed(2), +x.toFixed(1), +y.toFixed(1)]); onResult(r); return; }
  if(state.mode === 'end' && state.modeT > 1.5) askName();
}
function move(e){ const [x, y] = toPct(e); state.ptr.x = x; state.ptr.y = y; state.ptr.seen = true; }
cv.addEventListener('mousedown', down);
const cancelHold = () => { clearTimeout(holdT); holdT = null; };
addEventListener('mouseup', cancelHold); addEventListener('touchend', cancelHold);
cv.addEventListener('touchstart', down, {passive:false});
cv.addEventListener('mousemove', move);
cv.addEventListener('touchmove', e => { e.preventDefault(); move(e); }, {passive:false});
addEventListener('keydown', e => {
  if(state.mode === 'name' || state.panelOpen) return;
  const k = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.toLowerCase();
  if(k === 'g') state.recordAsPro = !state.recordAsPro;                         // staff shortcut: next run becomes a pro ghost
  if(k === 'o') openPanel();                                         // staff: booth operator panel
  if(k === 'f'){ try{ document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }catch(err){} }
  if(k === ' ' && (state.mode === 'attract' || state.mode === 'board')) start(state.choice);
  if(state.mode === 'attract' && ['1','2','3','4','5'].includes(k)) start(['normal','hard','pro','impossible','booth'][+k - 1]);
});
function askName(){ setMode('name'); nameEl.value = ''; nameEl.style.display = 'block'; nameEl.focus(); }
nameEl.addEventListener('keydown', e => { if(e.key === 'Enter') saveName(); });
function saveName(){
  const nm = (nameEl.value || 'AAA').toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(3, '_').slice(0, 3);
  nameEl.style.display = 'none'; nameEl.blur();
  const entry = {n:nm, s:state.sim.score, pro:state.recordAsPro, id:Date.now()};
  state.board.push(entry); state.board.sort((a, b) => b.s - a.s); state.board = state.board.slice(0, 10); store.set('board', state.board);
  state.lastRank = state.board.indexOf(entry);
  if(state.recordAsPro){
    state.ghost = {name:nm, seed:state.SEED, impossible: state.choice === 'impossible', pts:state.sim.pts, final:state.sim.score, path: state.path, shots:state.shotsRec, aspect:state.W/state.H, at:Date.now()};
    state.ghosts.push(state.ghost); state.ghosts = state.ghosts.slice(-12); store.set('ghosts', state.ghosts); store.set('active', state.ghost.at); state.recordAsPro = false;
  }
  state.idleT = 0; setMode('board');
}

// ================= update =================
// sky colour eases in and out over about two seconds, so mode changes never flash
function update(dt){
  { const live = state.mode === 'play' ? state.sim : (state.mode === 'attract' ? state.replay.sim : null);
    const k = Math.min(1, dt*1.4), ease = v => v*v*(3 - 2*v);
    state.skyRaw += ((live && live.cloud9 ? 1 : 0) - state.skyRaw)*k; state.jetRaw += ((live && live.jet ? 1 : 0) - state.jetRaw)*k;
    state.skyAmt = ease(Math.min(1, Math.max(0, state.skyRaw))); state.jetAmt = ease(Math.min(1, Math.max(0, state.jetRaw))); }
  state.modeT += dt; state.idleT += dt; state.shake = Math.max(0, state.shake - dt); state.flash = Math.max(0, state.flash - dt*1.5);
  if(state.mode === 'attract'){
    const rs = state.replay.sim; rs.step(dt); for(const ev of rs.events.splice(0)) onResult(ev, true);
    while(state.replay.shot < state.ghost.shots.length && state.ghost.shots[state.replay.shot][0] <= rs.t){
      const s = state.ghost.shots[state.replay.shot++]; onResult(rs.shoot(s[1], s[2], state.ghost.aspect || 16/9), true);
    }
    if(rs.t >= ROUND + 2) startReplay();
  }
  if(state.mode === 'count'){
    const before = Math.ceil(3 - (state.modeT - dt)), after = Math.ceil(3 - state.modeT);
    if(after !== before && after > 0) sfx.tick();
    if(state.modeT >= 3) setMode('play');
  }
  if(state.mode === 'play'){
    const wasNine = state.sim.cloud9, lastSec = Math.ceil(ROUND - state.sim.t);
    state.sim.step(dt); for(const ev of state.sim.events.splice(0)) onResult(ev);
    if(wasNine && !state.sim.cloud9) state.fx.push({x:50, y:30, txt:'streak lost', col:C.dim, a:0});
    if(state.sim.t > ROUND - CLUTCH && Math.ceil(ROUND - state.sim.t) !== lastSec) sfx.tick();
    state.pathT += dt; if(state.pathT >= PATH_DT){ state.pathT -= PATH_DT; state.path.push(+state.ptr.x.toFixed(1), +state.ptr.y.toFixed(1)); }
    if(state.sim.t >= ROUND){ state.sim.targets = []; state.idleT = 0; state.plays++; store.set('plays', state.plays); setMode('end'); sfx.end(); }
  }
  for(const f of state.fx) f.a += dt;
  state.fx = state.fx.filter(f => f.a < (f.big ? BIG : .8));
  for(const p of state.parts){ p.a += dt; p.x += p.vx*dt; p.y += p.vy*dt; p.vx *= .92; p.vy *= .92; }
  state.parts = state.parts.filter(p => p.a < .5);
  for(const c of state.clouds){ c.x -= c.v*dt; if(c.x < -c.w) c.x = state.W + c.w; }
  if((state.mode === 'board' || state.mode === 'end') && state.idleT > 25) setMode('attract');
}

// ################################################################
// SECTION: SPRITES
// planned: src/sprites.ts (background, targets, effects, ghost cursor)
// ################################################################
// ================= drawing helpers =================
function text(s, x, y, font, col, align='center'){
  cx.font = font; cx.fillStyle = col; cx.textAlign = align; cx.textBaseline = 'middle'; cx.fillText(s, x, y, state.W*.94);
}
function makeClouds(){
  const out = [];
  for(let k = 0; k < 9; k++) out.push({x: Math.random()*state.W*1.2, y: state.H*(.15 + Math.random()*.8), w: state.S*(14 + Math.random()*22), v: state.S*(1 + Math.random()*3)});
  return out;
}
function drawCloud(c, alpha){
  cx.globalAlpha = alpha; cx.fillStyle = '#ffffff';
  cx.beginPath();
  cx.ellipse(c.x, c.y, c.w*.5, c.w*.18, 0, 0, 7);
  cx.ellipse(c.x - c.w*.18, c.y - c.w*.1, c.w*.2, c.w*.17, 0, 0, 7);
  cx.ellipse(c.x + c.w*.1, c.y - c.w*.15, c.w*.24, c.w*.2, 0, 0, 7);
  cx.fill(); cx.globalAlpha = 1;
}
function mix(a, b, t){
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i+2), 16)), A = p(a), B = p(b);
  return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v)*t)).join(',') + ')';
}
function drawBg(nine, clutch, jet){
  const g = cx.createLinearGradient(0, 0, 0, state.H);
  g.addColorStop(0, mix('#08121c', '#2c7ec4', nine)); g.addColorStop(1, mix('#0e2235', '#9fd4ff', nine));
  cx.fillStyle = g; cx.fillRect(0, 0, state.W, state.H);
  cx.strokeStyle = C.grid; cx.lineWidth = 1;
  const step = state.S*6;
  cx.beginPath();
  for(let x = (state.W/2) % step; x < state.W; x += step){ cx.moveTo(x, 0); cx.lineTo(x, state.H); }
  for(let y = (state.H/2) % step; y < state.H; y += step){ cx.moveTo(0, y); cx.lineTo(state.W, y); }
  cx.stroke();
  for(const c of state.clouds) drawCloud(c, (.035 + nine*.5)*(1 - jet));
  if(jet > 0){
    // above the clouds: high-altitude night sky with fast wind streaks
    cx.globalAlpha = jet;
    const j = cx.createLinearGradient(0, 0, state.W, state.H);
    j.addColorStop(0, '#140a33'); j.addColorStop(.6, '#3b1478'); j.addColorStop(1, '#a3245f');
    cx.fillStyle = j; cx.fillRect(0, 0, state.W, state.H);
    const tt = performance.now()/1000;
    for(let k = 0; k < 28; k++){
      const yy = ((k*137.5) % 100)/100*state.H, len = state.S*(10 + (k*31 % 25)), sp = state.W*(1.2 + (k % 5)*.35);
      const xx = state.W - ((tt*sp + k*911) % (state.W + len*2)) + len;
      const g2 = cx.createLinearGradient(xx, 0, xx + len, 0);
      g2.addColorStop(0, 'rgba(255,255,255,0)'); g2.addColorStop(1, k % 3 ? 'rgba(255,255,255,.55)' : 'rgba(255,140,90,.7)');
      cx.strokeStyle = g2; cx.lineWidth = k % 4 ? 1.5 : 3;
      cx.beginPath(); cx.moveTo(xx, yy); cx.lineTo(xx + len, yy); cx.stroke();
    }
    cx.globalAlpha = 1;
  }
  // booth frame: corner brackets
  const m = state.S*2, L = state.S*7;
  cx.strokeStyle = clutch ? C.red : (jet > .5 ? '#ff8c5a' : nine > .5 ? '#ffffff' : C.sky); cx.lineWidth = state.S*.6;
  cx.globalAlpha = clutch ? .5 + .5*Math.sin(performance.now()/90) : .7;
  cx.beginPath();
  [[m, m, 1, 1], [state.W-m, m, -1, 1], [m, state.H-m, 1, -1], [state.W-m, state.H-m, -1, -1]].forEach(([x, y, sx, sy]) => {
    cx.moveTo(x + sx*L, y); cx.lineTo(x, y); cx.lineTo(x, y + sy*L);
  });
  cx.stroke(); cx.globalAlpha = 1;
}
function drawTarget(o){
  const X = o.x*state.W/100, Y = o.y*state.H/100, r = o.rpx || rad(o)*state.H/100;
  const k = 1 - o.age/o.life, pop = Math.min(1, o.age/.09);
  cx.save(); cx.translate(X, Y); cx.scale(pop, pop);
  if(o.kind === 'ally'){
    // teammate: shield with a small figure
    cx.fillStyle = 'rgba(91,227,166,.16)'; cx.strokeStyle = C.ally; cx.lineWidth = r*.12;
    cx.beginPath(); cx.moveTo(0, -r*.9); cx.lineTo(r*.75, -r*.55); cx.lineTo(r*.6, r*.35); cx.lineTo(0, r*.9); cx.lineTo(-r*.6, r*.35); cx.lineTo(-r*.75, -r*.55); cx.closePath();
    cx.fill(); cx.stroke();
    cx.fillStyle = C.ally;
    cx.beginPath(); cx.arc(0, -r*.2, r*.18, 0, 7); cx.fill();
    cx.beginPath(); cx.ellipse(0, r*.3, r*.32, r*.22, 0, Math.PI, 0); cx.fill();
  } else if(o.kind === 'gold'){
    cx.rotate(o.age*4);
    cx.fillStyle = C.gold; cx.beginPath();
    for(let i = 0; i < 10; i++){ const a = i*Math.PI/5, rr = i % 2 ? r*.45 : r; cx.lineTo(Math.cos(a)*rr, Math.sin(a)*rr); }
    cx.closePath(); cx.fill();
    cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(0, 0, r*.18, 0, 7); cx.fill();
  } else if(o.kind === 'decoy'){
    // decoy: the same drone, glitching (jitter, colour-split ghosts, scan-line cuts, flicker, an X for an eye)
    const t = o.age + o.spin;
    if(Math.sin(t*37)*Math.sin(t*11) > .55) cx.translate((Math.random() - .5)*r*.25, (Math.random() - .5)*r*.12);
    cx.globalAlpha = Math.floor(t*7) % 5 === 0 ? .35 : 1;
    for(const [col, off] of [['rgba(0,220,255,.55)', -r*.07], ['rgba(255,40,160,.55)', r*.07], [C.foe, 0]]){
      cx.save(); cx.translate(off, 0);
      cx.save(); cx.rotate(o.spin + o.age*2.2); cx.strokeStyle = col; cx.lineWidth = r*.1;
      cx.beginPath(); for(let i = 0; i < 4; i++){ const a = i*Math.PI/2; cx.moveTo(Math.cos(a)*r*.62, Math.sin(a)*r*.62); cx.lineTo(Math.cos(a)*r*.98, Math.sin(a)*r*.98); } cx.stroke(); cx.restore();
      cx.fillStyle = off ? 'rgba(0,0,0,0)' : '#2a1408'; cx.strokeStyle = col; cx.lineWidth = r*.1;
      cx.beginPath(); for(let i = 0; i < 6; i++){ const a = i*Math.PI/3 + Math.PI/6; cx.lineTo(Math.cos(a)*r*.62, Math.sin(a)*r*.62); } cx.closePath(); cx.fill(); cx.stroke();
      cx.restore();
    }
    cx.strokeStyle = C.foe; cx.lineWidth = r*.09; cx.beginPath();
    cx.moveTo(-r*.18, -r*.18); cx.lineTo(r*.18, r*.18); cx.moveTo(r*.18, -r*.18); cx.lineTo(-r*.18, r*.18); cx.stroke();
    cx.fillStyle = '#08121c'; for(let k2 = 0; k2 < 3; k2++){ const yy = ((t*90*r/80 + k2*r*.46) % (r*1.6)) - r*.8; cx.fillRect(-r, yy, r*2, r*.06); }
    cx.globalAlpha = 1;
  } else {
    // enemy drone: hexagon body, blinking eye, spinning rotor arms
    cx.save(); cx.rotate(o.spin + o.age*2.2);
    cx.strokeStyle = C.foe; cx.lineWidth = r*.1;
    cx.beginPath(); for(let i = 0; i < 4; i++){ const a = i*Math.PI/2; cx.moveTo(Math.cos(a)*r*.62, Math.sin(a)*r*.62); cx.lineTo(Math.cos(a)*r*.98, Math.sin(a)*r*.98); } cx.stroke();
    cx.restore();
    cx.fillStyle = '#2a1408'; cx.strokeStyle = C.foe; cx.lineWidth = r*.1;
    cx.beginPath(); for(let i = 0; i < 6; i++){ const a = i*Math.PI/3 + Math.PI/6; cx.lineTo(Math.cos(a)*r*.62, Math.sin(a)*r*.62); } cx.closePath(); cx.fill(); cx.stroke();
    const blink = (o.age*3 + o.spin) % 2 < .12 ? .2 : 1;
    cx.fillStyle = C.foe; cx.beginPath(); cx.ellipse(0, 0, r*.24, r*.24*blink, 0, 0, 7); cx.fill();
    cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(r*.07, -r*.07*blink, r*.07, 0, 7); cx.fill();
  }
  if(!o.rpx){ cx.strokeStyle = 'rgba(234,245,255,.6)'; cx.lineWidth = Math.max(2, r*.06);
  cx.beginPath(); cx.arc(0, 0, r*1.12, -Math.PI/2, -Math.PI/2 + k*Math.PI*2); cx.stroke(); }
  cx.restore();
}
function drawFx(){
  for(const p of state.parts){ cx.globalAlpha = 1 - p.a/.5; cx.fillStyle = p.col; cx.fillRect(p.x - state.S*.4, p.y - state.S*.4, state.S*.8, state.S*.8); }
  for(const f of state.fx){
    const X = f.x*state.W/100, Y = f.y*state.H/100;
    if(f.big){
      // title pops then settles faint; the line under it stays readable for most of the banner
      const t = f.a;
      cx.globalAlpha = t < 1.1 ? 1 : Math.max(.22, 1 - (t - 1.1)*1.5);
      if(t > BIG - .4) cx.globalAlpha *= (BIG - t)/.4;
      text(f.txt, X, Y, HEAD(state.S*(16 + Math.min(t, 1)*3)), '#ffffff');
      cx.globalAlpha = t > BIG - .6 ? Math.max(0, (BIG - t)/.6) : Math.min(1, t*3);
      cx.fillStyle = 'rgba(8,18,28,.35)'; cx.fillRect(0, Y + state.S*8, state.W, state.S*8);
      text(f.sub, X, Y + state.S*12, HEAD(state.S*4.2), '#ffffff');
      continue;
    }
    cx.globalAlpha = 1 - f.a/.8;
    if(f.ring){ cx.strokeStyle = f.col; cx.lineWidth = 2; cx.beginPath(); cx.arc(X, Y, state.S*(3 + f.a*16), 0, 7); cx.stroke(); }
    text(f.txt, X, Y - f.a*state.S*9, MONO(state.S*3), f.col);
  }
  cx.globalAlpha = 1;
}
function crosshair(x, y, col, alpha, size){
  const X = x*state.W/100, Y = y*state.H/100, r = state.S*size;
  cx.globalAlpha = alpha; cx.strokeStyle = col; cx.lineWidth = 2;
  cx.beginPath(); cx.arc(X, Y, r, 0, 7);
  cx.moveTo(X - r*1.8, Y); cx.lineTo(X - r*.5, Y); cx.moveTo(X + r*.5, Y); cx.lineTo(X + r*1.8, Y);
  cx.moveTo(X, Y - r*1.8); cx.lineTo(X, Y - r*.5); cx.moveTo(X, Y + r*.5); cx.lineTo(X, Y + r*1.8);
  cx.stroke(); cx.globalAlpha = 1;
}
function ghostPos(t){
  const p = state.ghost.path, n = p.length/2; if(!n) return null;
  const i = Math.min(n - 1, Math.max(0, t/PATH_DT)), a = Math.floor(i), b = Math.min(n - 1, a + 1), f = i - a;
  return [p[a*2]*(1-f) + p[b*2]*f, p[a*2+1]*(1-f) + p[b*2+1]*f];
}
function ghostScore(t){
  const i = Math.min(state.ghost.pts.length - 1, Math.max(0, t/SAMPLE)), a = Math.floor(i), b = Math.min(state.ghost.pts.length - 1, a + 1);
  return state.ghost.pts[a]*(1 - (i - a)) + state.ghost.pts[b]*(i - a);
}
function drawGhost(t){
  // the pro's recorded cursor, with a faint trail
  for(let k = 6; k >= 0; k--){
    const p = ghostPos(t - k*.04); if(!p) return;
    crosshair(p[0], p[1], C.sky, k ? .08 : .45, k ? 1.2 : 1.6);
  }
  const p = ghostPos(t), intro = state.mode === 'play' && t < 6;
  text(intro ? 'GHOST: ' + state.ghost.name + "'s recorded run" : state.ghost.name, p[0]*state.W/100, p[1]*state.H/100 - state.S*4.2, MONO(state.S*(intro ? 2.4 : 1.8)), intro ? C.sky : 'rgba(124,199,255,.6)');
}

// ################################################################
// SECTION: SCREENS
// planned: src/screens.ts (race bar, HUD, chart, legend, picker, draw)
// ################################################################
function drawRace(){
  const g = ghostScore(state.sim.t), you = state.sim.score;
  const x0 = state.W*.1, x1 = state.W*.9, y = state.S*8;
  const top = Math.max(state.ghost.final, you, 1)*1.06;
  cx.lineCap = 'round';
  cx.strokeStyle = 'rgba(111,136,160,.5)'; cx.lineWidth = state.S*.5;
  cx.beginPath(); cx.moveTo(x0, y); cx.lineTo(x1, y); cx.stroke();
  const gx = x0 + (x1 - x0)*g/top, yx = x0 + (x1 - x0)*you/top;
  cx.strokeStyle = C.sky; cx.globalAlpha = .55; cx.beginPath(); cx.moveTo(x0, y); cx.lineTo(gx, y); cx.stroke(); cx.globalAlpha = 1;
  cx.strokeStyle = C.gold; cx.beginPath(); cx.moveTo(x0, y + state.S*1.2); cx.lineTo(yx, y + state.S*1.2); cx.stroke();
  // ghost: a little sheet shape
  cx.globalAlpha = .75; cx.fillStyle = C.sky;
  cx.beginPath(); cx.arc(gx, y - state.S*.6, state.S*1.5, Math.PI, 0); cx.lineTo(gx + state.S*1.5, y + state.S*1.2);
  for(let i = 0; i < 4; i++) cx.lineTo(gx + state.S*1.5 - (i + .5)*state.S*.75, y + state.S*(i % 2 ? 1.2 : .5));
  cx.lineTo(gx - state.S*1.5, y + state.S*1.2); cx.closePath(); cx.fill(); cx.globalAlpha = 1;
  text(state.ghost.name, gx, y - state.S*3.6, MONO(state.S*1.9), C.sky);
  cx.fillStyle = C.gold; cx.beginPath(); cx.arc(yx, y + state.S*1.2, state.S*1.2, 0, 7); cx.fill();
  text('YOU', yx, y + state.S*4.2, MONO(state.S*1.9), C.gold);
  const d = Math.round(you - g);
  text((d >= 0 ? '+' : '') + d + (d >= 0 ? '  ahead' : '  behind'), state.W/2, state.S*15, MONO(state.S*2.6), d >= 0 ? C.ally : C.foe);
}
function drawHud(s){
  text(String(s.score).padStart(5, '0'), state.S*4, state.H - state.S*5, MONO(state.S*5.5), C.ink, 'left');
  const m = s.mult;
  text('x' + m.toFixed(1) + '   streak ' + s.combo, state.S*4, state.H - state.S*10.5, MONO(state.S*2.4), m > 1 ? C.gold : C.dim, 'left');
  // streak pips: first toward Cloud 9, then toward Jet Stream
  const stage2 = s.combo >= NINE, total = stage2 ? JET - NINE : NINE, have = stage2 ? s.combo - NINE : s.combo;
  for(let i = 0; i < total; i++){
    cx.fillStyle = i < have || s.jet ? (stage2 ? '#ff8c5a' : C.sky) : 'rgba(111,136,160,.35)';
    cx.beginPath(); cx.arc(state.S*5 + i*state.S*2.6, state.H - state.S*14.5, state.S*.8, 0, 7); cx.fill();
  }
  const label = s.jet ? 'JET STREAM x3' : stage2 ? 'CLOUD 9 x2 · to jet stream' : 'to cloud 9';
  text(label, state.S*5 + total*state.S*2.6 + state.S*.5, state.H - state.S*14.5, MONO(state.S*1.8), s.jet ? '#ff8c5a' : stage2 ? '#ffffff' : C.dim, 'left');
  const rem = Math.max(0, ROUND - s.t);
  text(rem.toFixed(1), state.W - state.S*4, state.H - state.S*5, MONO(state.S*5.5), rem < CLUTCH ? C.red : C.ink, 'right');
  if(rem < CLUTCH && rem > 0) text('CLUTCH TIME  x2', state.W - state.S*4, state.H - state.S*10.5, HEAD(state.S*2.6), C.red, 'right');
}
function drawChart(x, y, w, h){
  // your score line against the ghost's, across the 45 seconds
  const top = Math.max(state.ghost.final, state.sim.score, 1)*1.05;
  cx.strokeStyle = 'rgba(111,136,160,.35)'; cx.lineWidth = 1; cx.strokeRect(x, y, w, h);
  const cl = x + w*(ROUND - CLUTCH)/ROUND;
  cx.fillStyle = 'rgba(255,77,109,.08)'; cx.fillRect(cl, y, x + w - cl, h);
  text('clutch', cl + state.S*.8, y + state.S*1.6, MONO(state.S*1.5, 400), C.red, 'left');
  const line = (pts, col, width) => {
    cx.strokeStyle = col; cx.lineWidth = width; cx.beginPath();
    pts.forEach((v, i) => { const px = x + w*Math.min(1, i*SAMPLE/ROUND), py = y + h - h*v/top; i ? cx.lineTo(px, py) : cx.moveTo(px, py); });
    cx.stroke();
  };
  line(state.ghost.pts, C.sky, state.S*.4); line(state.sim.pts, C.gold, state.S*.6);
  text(state.ghost.name, x + w + state.S*1, y + h - h*state.ghost.final/top, MONO(state.S*1.8), C.sky, 'left');
  text('YOU', x + w + state.S*1, y + h - h*state.sim.score/top + state.S*2.2, MONO(state.S*1.8), C.gold, 'left');
}

function drawLegend(y, withDecoy){
  // the target types and what they do, drawn with the real sprites
  const items = [['foe', 'HIT', '+ points', C.foe], ['ally', "DON'T HIT", 'teammate -150', C.ally], ['gold', 'BONUS', 'star +400', C.gold]];
  if(withDecoy) items.push(['decoy', 'LET IT GO', 'decoy: +150 if untouched, -200 if hit · IMPOSSIBLE only', C.decoy]);
  const tall = state.W < state.H*1.1, n = items.length;
  if(tall){
    // two columns on a portrait screen
    const colW = state.W*.46, rowH = state.S*10;
    items.forEach(([kind, head, sub, col], i) => {
      const x = state.W/2 - colW + (i % 2)*colW + state.S*6, yy = y + Math.floor(i/2)*rowH - (Math.ceil(n/2) - 1)*rowH/2;
      drawTarget({x: x/state.W*100, y: yy/state.H*100, kind, age: 1, life: 1e9, t: 0, spin: .4, rpx: state.S*4});
      text(head, x + state.S*6, yy - state.S*1.7, HEAD(state.S*3), col, 'left');
      cx.save(); cx.font = MONO(state.S*1.9, 400); cx.fillStyle = C.dim; cx.textAlign = 'left'; cx.textBaseline = 'middle';
      cx.fillText(kind === 'decoy' ? 'skip it: IMPOSSIBLE only' : sub, x + state.S*6, yy + state.S*2, colW - state.S*13); cx.restore();
    });
    return;
  }
  const gap = Math.min(state.W*.92/n, state.S*44);
  items.forEach(([kind, head, sub, col], i) => {
    const x = state.W/2 + (i - (n - 1)/2)*gap - state.S*9;
    drawTarget({x: x/state.W*100, y: y/state.H*100, kind, age: 1, life: 1e9, t: 0, spin: .4, rpx: state.S*4});
    text(head, x + state.S*6, y - state.S*1.7, HEAD(state.S*3), col, 'left');
    cx.save(); cx.font = MONO(state.S*1.9, 400); cx.fillStyle = C.dim; cx.textAlign = 'left'; cx.textBaseline = 'middle';
    cx.fillText(kind === 'decoy' ? 'skip it, IMPOSSIBLE only' : sub, x + state.S*6, y + state.S*2, gap - state.S*13); cx.restore();
  });
}

function drawPick(cy){
  // difficulty = which ghost you race
  const opts = [['normal', 'NORMAL', 'vs HOUSE ' + state.HOUSE.final, C.sky], ['hard', 'HARD', 'vs ACE ' + state.ACE.final, C.foe], ['pro', 'PRO', 'vs the developer ' + state.DEV.final, C.gold], ['impossible', 'IMPOSSIBLE', 'decoys · vs AI ' + state.IMP.final, C.decoy]];
  const booth = boothGhost(); if(booth) opts.push(['booth', 'BOOTH PRO', 'vs ' + booth.name + ' ' + booth.final, '#ffffff']);
  const n = opts.length, tall = state.W < state.H*1.1, gap = state.S*2;
  const cols = tall ? 2 : n, bw = tall ? (state.W*.92 - gap)/2 : Math.min(state.S*40, (state.W*.94 - gap*(n - 1))/n), bh = state.S*11;
  state.pickBtns = opts.map(([c, head, sub, col], i) => {
    const ci = i % cols, ri = Math.floor(i/cols), inRow = Math.min(cols, n - ri*cols);
    const x = state.W/2 - (inRow*bw + (inRow - 1)*gap)/2 + ci*(bw + gap);
    const y = cy - bh/2 + ri*(bh + gap) - (tall ? state.S*3 : 0);
    const pulse = .55 + .45*Math.sin(state.modeT*4 + i);
    cx.fillStyle = 'rgba(8,18,28,.9)'; cx.fillRect(x, y, bw, bh);
    cx.strokeStyle = col; cx.lineWidth = state.S*.5; cx.globalAlpha = pulse; cx.strokeRect(x, y, bw, bh); cx.globalAlpha = 1;
    cx.save(); cx.font = HEAD(state.S*4.4); cx.fillStyle = col; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(head, x + bw/2, y + bh*.36, bw - state.S*2); cx.restore();
    cx.save(); cx.font = MONO(state.S*2); cx.fillStyle = C.dim; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(sub, x + bw/2, y + bh*.74, bw - state.S*2); cx.restore();
    return {x, y, w: bw, h: bh, c};
  });
  const ty = state.pickBtns[state.pickBtns.length - 1].y + bh + state.S*3.5;
  text('tap a ghost to race it', state.W/2, ty, MONO(state.S*2, 400), C.dim);
  // booth operator button
  cx.font = MONO(state.S*2); const ow = cx.measureText('BOOTH OPERATOR').width + state.S*6, oh = state.S*6.5;
  state.opBtn = {x: state.W/2 - ow/2, y: ty + state.S*4, w: ow, h: oh};
  cx.strokeStyle = C.dim; cx.lineWidth = 2; cx.strokeRect(state.opBtn.x, state.opBtn.y, ow, oh);
  text('BOOTH OPERATOR', state.W/2, state.opBtn.y + oh/2, MONO(state.S*2), C.ink);
}

// ================= draw =================
function draw(){
  cx.save();
  if(state.shake > 0) cx.translate((Math.random() - .5)*state.S*1.6, (Math.random() - .5)*state.S*1.6);
  const live = state.mode === 'play' ? state.sim : (state.mode === 'attract' ? state.replay.sim : null);
  drawBg(state.skyAmt, state.mode === 'play' && state.sim.t > ROUND - CLUTCH, state.jetAmt);

  if(state.mode === 'attract'){
    const rs = state.replay.sim;
    rs.targets.forEach(drawTarget); drawFx(); drawGhost(rs.t);
    cx.fillStyle = 'rgba(8,18,28,.82)'; cx.fillRect(0, state.H*.24, state.W, state.H*.66);
    text('CLUTCH GHOST', state.W/2, state.H*.34, HEAD(state.S*10), C.ink);
    text('45 seconds against a ghost: the replay of ' + state.ghost.name + "'s run", state.W/2, state.H*.44, MONO(state.S*2.6, 400), C.sky);
    drawLegend(state.H*.53, true);
    text('9 in a row = CLOUD 9 (x2)   ·   20 in a row = JET STREAM (x3)', state.W/2, state.H*.615, MONO(state.S*2.1, 400), C.cloud);
    drawPick(state.H*.71);
    if(state.board.length) text('booth best: ' + state.board[0].n + '  ' + state.board[0].s, state.W/2, Math.max(state.H*.9, state.opBtn.y + state.opBtn.h + state.S*4), MONO(state.S*2.2), C.dim);
  }
  if(state.mode === 'count'){
    text(String(Math.ceil(3 - state.modeT)), state.W/2, state.H*.3, MONO(state.S*22), C.ink);
    drawLegend(state.H*.6, state.choice === 'impossible');
    text('the blue crosshair is the GHOST', state.W/2, state.H*.77, HEAD(state.S*3), C.sky);
    text('a replay of ' + state.ghost.name + "'s run on these exact targets. beat its score (" + state.ghost.final + ')', state.W/2, state.H*.82, MONO(state.S*2, 400), C.sky);
    if(state.recordAsPro) text('RECORDING PRO GHOST', state.W/2, state.H*.86, HEAD(state.S*3), C.gold);
  }
  if(state.mode === 'play'){
    drawGhost(state.sim.t);
    state.sim.targets.forEach(drawTarget); drawFx(); drawRace(); drawHud(state.sim);
  }
  if(state.mode === 'end' || state.mode === 'name'){
    const won = state.sim.score >= state.ghost.final;
    text(won ? 'YOU BEAT THE GHOST' : 'THE GHOST WINS', state.W/2, state.H*.11, HEAD(state.S*6.5), won ? C.gold : C.foe);
    text(String(state.sim.score), state.W/2, state.H*.24, MONO(state.S*11), C.ink);
    const avg = state.sim.react.length ? Math.round(state.sim.react.reduce((a, b) => a + b, 0)/state.sim.react.length*1000) : 0;
    const acc = state.sim.shots ? Math.round(state.sim.hits/state.sim.shots*100) : 0;
    const stats = [['reaction', avg + ' ms'], ['accuracy', acc + '%'], ['best streak', String(state.sim.best)], ['cloud 9', state.sim.nines + 'x'], ['jet stream', state.sim.jets + 'x'], ['teammates hit', String(state.sim.ally)]];
    const cw = Math.min(state.W*.15, state.S*26);
    stats.forEach(([k, v], i) => {
      const x = state.W/2 + (i - 2.5)*cw;
      text(v, x, state.H*.35, MONO(state.S*3.6), C.ink); text(k, x, state.H*.395, MONO(state.S*1.7, 400), C.dim);
    });
    drawChart(state.W*.2, state.H*.46, state.W*.58, state.H*.22);
    if(state.mode === 'end' && state.modeT > 1.5 && Math.floor(state.modeT*2) % 2 === 0) text('TAP TO SIGN THE BOARD', state.W/2, state.H*.8, HEAD(state.S*3.6), C.gold);
    if(state.mode === 'name') text('type 3 letters, then Enter', state.W/2, state.H*.86, MONO(state.S*2.1, 400), C.dim);
  }
  if(state.mode === 'board'){
    text('TODAY AT THE BOOTH', state.W/2, state.H*.11, HEAD(state.S*5.5), C.ink);
    text('ghost to beat: ' + state.ghost.name + '  ' + state.ghost.final, state.W/2, state.H*.18, MONO(state.S*2.2, 400), C.sky);
    state.board.forEach((b, i) => {
      const y = state.H*.27 + i*state.S*5.6, me = i === state.lastRank;
      if(me){ cx.fillStyle = 'rgba(255,209,102,.1)'; cx.fillRect(state.W/2 - state.S*28, y - state.S*2.5, state.S*56, state.S*5); }
      text(String(i + 1).padStart(2, ' ') + '.  ' + b.n + (b.pro ? ' PRO' : '    ') + '  ' + String(b.s).padStart(6, ' '), state.W/2, y, MONO(state.S*3.2), me ? C.gold : (b.pro ? C.sky : C.ink));
    });
    text('tap to continue', state.W/2, state.H*.93, MONO(state.S*2.2, 400), C.dim);
  }
  if(state.flash > 0){ cx.fillStyle = 'rgba(255,255,255,' + (state.flash*.35) + ')'; cx.fillRect(0, 0, state.W, state.H); }
  if(state.ptr.seen) crosshair(state.ptr.x, state.ptr.y, state.mode === 'play' ? C.gold : C.ink, state.mode === 'play' ? .95 : .5, state.mode === 'play' ? 1.4 : 1);
  text('a Yuyu Studio game', state.W - state.S*3, state.S*3.4, MONO(state.S*1.5, 400), C.dim, 'right');
  cx.restore();
}


// ################################################################
// SECTION: OPERATOR PANEL
// planned: src/panel.ts
// ################################################################
// ================= booth operator panel =================
// Opened with the O key, or by holding the top-left corner for 2.5 seconds on a touch screen.
const panel = document.getElementById('panel');
function esc(v){ return String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function openPanel(){ state.panelOpen = true; renderPanel(); panel.hidden = false; }
function closePanel(){ state.panelOpen = false; panel.hidden = true; state.idleT = 0; }
let armed = '';
function renderPanel(){
  const mine = state.ghosts.filter(g => g.seed === state.SEED);
  panel.innerHTML = `
    <h2>Booth operator</h2>
    <p class="m">${state.plays} runs played on this screen · ${boothGhost() ? 'booth PRO: ' + esc(boothGhost().name) : 'no booth PRO yet'}</p>
    <h3>Booth PRO ghost (extra option on the start screen)</h3>
    <button data-a="rec" class="${state.recordAsPro ? 'on' : ''}">${state.recordAsPro ? 'Recording: next run becomes a pro ghost' : 'Record the next run as a booth PRO ghost'}</button>
    <ul>
      ${mine.map(g => `<li><button data-a="use" data-i="${g.at}" class="${boothGhost() === g ? 'on' : ''}">${esc(g.name)} · ${g.final}</button>
        <button data-a="copy" data-i="${g.at}" class="x">${armed === 'copied' + g.at ? 'Copied' : 'Copy'}</button>
        <button data-a="del" data-i="${g.at}" class="x">${armed === 'del' + g.at ? 'Tap again to delete' : 'Delete'}</button></li>`).join('')}
    </ul>
    <h3>Today</h3>
    <button data-a="reset">${armed === 'reset' ? 'Tap again: clear the leaderboard' : 'New day: clear the leaderboard'}</button>
    <button data-a="full">Full screen</button>
    <button data-a="close" class="go">Back to the game</button>`;
}
panel.addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return;
  const a = b.dataset.a, i = b.dataset.i;
  const confirm2 = key => { if(armed === key){ armed = ''; return true; } armed = key; renderPanel(); return false; };
  if(a !== 'del' && a !== 'reset' && a !== 'seed') armed = '';
  if(a === 'rec') state.recordAsPro = !state.recordAsPro;
  if(a === 'use'){ const g = state.ghosts.find(g => String(g.at) === i); store.set('active', g ? g.at : null); }
  if(a === 'copy'){
    // the run as text, so it can be sent to the developer and built into the game
    const g = state.ghosts.find(g => String(g.at) === i);
    if(!g) return;
    const data = JSON.stringify({final:g.final, aspect:+(g.aspect || 0).toFixed(4), shots:g.shots});
    const manual = () => { renderPanel(); panel.insertAdjacentHTML('beforeend', '<p class="m">Copy did not work here. Press and hold the box, Select all, Copy:</p><textarea readonly id="gdata"></textarea>'); const t = document.getElementById('gdata'); t.value = data; t.focus(); t.select(); };
    try{ navigator.clipboard.writeText(data).then(() => { armed = 'copied' + i; renderPanel(); }).catch(manual); }catch(err){ manual(); }
    return;
  }
  if(a === 'del'){ if(!confirm2('del' + i)) return; state.ghosts = state.ghosts.filter(g => String(g.at) !== i); store.set('ghosts', state.ghosts); if(!state.ghosts.includes(state.ghost)){ state.choice = 'normal'; state.ghost = state.HOUSE; } startReplay(); }
  if(a === 'reset'){ if(!confirm2('reset')) return; state.board = []; state.plays = 0; state.lastRank = -1; store.set('board', state.board); store.set('plays', 0); }
  if(a === 'full'){ try{ document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }catch(err){} }
  if(a === 'close'){ closePanel(); return; }
  renderPanel();
});

// ################################################################
// SECTION: LOOP
// stays in src/main.ts
// ################################################################
// ================= loop =================
addEventListener('resize', resize); resize();
let last = performance.now();
function frame(t){
  const dt = Math.min(.05, (t - last)/1000); last = t;
  update(dt); draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__cg = {botRun, get SCHED_X(){ return state.SCHED_X; }, get IMP(){ return state.IMP; }, replayRun, get DEV(){ return state.DEV; }, get ACE(){ return state.ACE; }, get sim(){ return state.sim; }, get mode(){ return state.mode; }, get HOUSE(){ return state.HOUSE; }, get SCHED(){ return state.SCHED; }, openPanel};
