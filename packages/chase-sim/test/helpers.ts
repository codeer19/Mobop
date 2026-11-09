/**
 * Test helpers. Everything here measures the generator's guarantees through the public step() only
 * (not through the generator's own window code), so the property tests are independent checks.
 */
import {
  COUNTDOWN_TICKS,
  FIRST_OBSTACLE_S,
  GHOST_SLIDE_HITBOX,
  TICK_HZ,
  buildTrack,
  createRun,
  isGround,
  obstacleHitbox,
  reactionTicks,
  runStartX,
  step,
  type ChaseEvent,
  type ChaseIntent,
  type ChaseState,
  type Ghost,
  type Obstacle,
  type Track,
  type TrackSlot,
} from '../src/index.js';

export function slots(widths: readonly number[], heightMm = 150): TrackSlot[] {
  return widths.map((w, i) => ({ playerId: `p${i + 1}`, widthMm: w, heightMm }));
}

export function track4(): Track {
  return buildTrack(slots([70, 70, 70, 70]), { gapMm: 8 });
}

/** A run that is past the countdown (phase 'run', phaseTicks 0). */
export function started(track: Track, seed = 1): ChaseState {
  let s = createRun(track, { seed });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  return s;
}

/** Replace the obstacles with a fixed set and push generation far away so nothing else appears. */
export function withObstacles(s: ChaseState, obstacles: Obstacle[]): ChaseState {
  return { ...s, obstacles, spawnedTo: 1e7, nextObstacleId: 1000 };
}

export function activePlayer(s: ChaseState): string {
  return s.track.rects[s.activeSlot]!.playerId;
}

export function intent(s: ChaseState, kind: ChaseIntent['kind']): ChaseIntent[] {
  return [{ kind, playerId: activePlayer(s) }];
}

/** Run n ticks; collects events. */
export function runTicks(s: ChaseState, n: number, intentsAt?: (s: ChaseState, i: number) => ChaseIntent[]): { state: ChaseState; events: ChaseEvent[] } {
  const events: ChaseEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = step(s, intentsAt ? intentsAt(s, i) : []);
    events.push(...r.events);
    s = r.state;
  }
  return { state: s, events };
}

export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

// ---------------- run analysis (through step() only) ----------------

const BACK = GHOST_SLIDE_HITBOX.x0; // furthest-back hitbox edge (-4.6)

function freeGhost(s: ChaseState): Ghost {
  return { x: s.ghost.x, y: s.track.floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false };
}

export function actionFor(o: Obstacle): ChaseIntent['kind'] {
  return isGround(o.kind) ? 'jump' : 'slide';
}

/** Act for `o` at run tick k (ghost free, only `o` on the track); free = first tick past o, landed, not sliding. */
function trial(states: readonly ChaseState[], k: number, o: Obstacle): { ok: boolean; free: number } {
  let s: ChaseState = { ...states[k]!, ghost: freeGhost(states[k]!), obstacles: [o], spawnedTo: 1e7 };
  const x1 = obstacleHitbox(o, s.track).x1;
  let intents = intent(s, actionFor(o));
  let passed = false;
  for (let i = 0; i < 400; i++) {
    s = step(s, intents).state;
    intents = [];
    if (s.phase === 'over') return { ok: false, free: -1 };
    if (s.ghost.x + BACK > x1) passed = true;
    if (passed && s.ghost.onGround && s.ghost.state === 'run') return { ok: true, free: k + i + 1 };
  }
  return { ok: false, free: -1 };
}

export interface Analysed {
  o: Obstacle;
  /** First run tick at which the obstacle is in the state (visible to clients). */
  vis: number;
  /** Earliest / latest run tick at which the action clears it (free ghost, real step()). */
  e: number;
  l: number;
  contact: number;
  /** First tick the ghost is free again after acting at l. */
  freeAfterL: number;
  /** First run tick of the control period that contains l (from the real activeSlot). */
  hs: number;
  /** reactionTicks at the obstacle. */
  react: number;
}

export interface RunAnalysis {
  track: Track;
  /** states[k] = the state at run tick k for an untouchable ghost (exact x, obstacles, activeSlot). */
  states: ChaseState[];
  list: Analysed[];
}

/**
 * Run `ticks` run ticks with a ghost held far above the track (it can't hit anything; x, obstacle
 * generation and handoffs do not depend on the ghost's height), then measure every obstacle's window.
 */
export function analyseRun(track: Track, seed: number, ticks: number): RunAnalysis {
  let s = started(track, seed);
  const states: ChaseState[] = [];
  const vis = new Map<number, { o: Obstacle; k: number }>();
  for (let k = 0; k <= ticks; k++) {
    states.push(s);
    for (const o of s.obstacles) if (!vis.has(o.id)) vis.set(o.id, { o, k });
    s = step({ ...s, ghost: { ...s.ghost, y: -1000, vy: 0, onGround: false, state: 'jump', fastFall: false } }, []).state;
  }
  const startX = runStartX(track);
  const list: Analysed[] = [];
  const multi = track.rects.length > 1;
  for (const { o, k: v } of [...vis.values()].sort((a, b) => a.o.id - b.o.id)) {
    const hb = obstacleHitbox(o, track);
    // contact: first tick during which an idle free ghost hits it
    let lo = 0;
    let hi = states.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (states[mid]!.ghost.x + 4.8 + 10 < hb.x0) lo = mid;
      else hi = mid;
    }
    let contact = -1;
    for (let k = lo; k < states.length - 1; k++) {
      const t = step({ ...states[k]!, ghost: freeGhost(states[k]!), obstacles: [o], spawnedTo: 1e7 }, []).state;
      if (t.phase === 'over') {
        contact = k;
        break;
      }
    }
    if (contact < 0 || contact > states.length - 300) break; // too close to the end of the analysed stretch
    let l = -1;
    let freeAfterL = -1;
    for (let k = contact - 1; k >= 0 && k >= contact - 150; k--) {
      const t = trial(states, k, o);
      if (t.ok) {
        l = k;
        freeAfterL = t.free;
        break;
      }
    }
    let e = l;
    while (e > 0 && trial(states, e - 1, o).ok) e--;
    let hsk = l;
    if (multi && l >= 0) while (hsk > 0 && states[hsk - 1]!.activeSlot === states[l]!.activeSlot) hsk--;
    else hsk = 0;
    list.push({ o, vis: v, e, l, contact, freeAfterL, hs: hsk, react: reactionTicks(o.x - startX) });
  }
  return { track, states, list };
}

/** Every rule violation found in an analysis (empty = all obstacles fine). */
export function ruleViolations(a: RunAnalysis): string[] {
  const out: string[] = [];
  const first = Math.ceil(FIRST_OBSTACLE_S * TICK_HZ);
  a.list.forEach((x, i) => {
    const tag = `#${x.o.id} ${x.o.kind}`;
    if (x.l < 0) {
      out.push(`${tag}: not clearable`);
      return;
    }
    if (x.l - x.e + 1 < 3) out.push(`${tag}: window ${x.l - x.e + 1} ticks`);
    if (x.e < x.hs) out.push(`${tag}: window split by a handoff (e ${x.e} < period start ${x.hs})`);
    if (a.track.rects.length > 1 && x.l - x.hs < x.react) out.push(`${tag}: lead ${x.l - x.hs} < ${x.react}`);
    if (x.l - x.vis < x.react) out.push(`${tag}: visible only ${x.l - x.vis} ticks before the latest action`);
    const p = a.list[i - 1];
    if (p) {
      if (x.e < p.freeAfterL) out.push(`${tag}: earliest ${x.e} before free ${p.freeAfterL}`);
      if (x.l - p.freeAfterL < x.react) out.push(`${tag}: reaction after previous ${x.l - p.freeAfterL} < ${x.react}`);
    } else if (x.l < Math.max(first, x.react)) {
      out.push(`${tag}: first obstacle too early (${x.l})`);
    }
  });
  return out;
}

export type BotMode = 'earliest' | 'latest' | 'random';

export interface BotResult {
  state: ChaseState;
  actions: { id: number; tick: number }[];
}

/** Tiny seeded PRNG for bot delays (independent of the sim RNG). */
function lcg(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/**
 * Play the real run with a planned bot: per obstacle it acts at the earliest visible feasible tick, the
 * latest feasible tick, or (random) after a random delay of 0..reaction ticks from the moment it may react
 * (obstacle visible, ghost free after its previous action, its phone in control), clamped to the window.
 */
export function playBot(a: RunAnalysis, seed: number, mode: BotMode, botSeed = 1): BotResult {
  const rand = lcg(botSeed);
  const at = new Map<number, Analysed>();
  const actions: { id: number; tick: number }[] = [];
  let prevFree = 0;
  for (const x of a.list) {
    let t: number;
    if (mode === 'earliest') t = Math.max(x.e, x.vis);
    else if (mode === 'latest') t = x.l;
    else {
      const ref = Math.max(x.vis, x.hs, prevFree);
      t = Math.min(x.l, Math.max(x.e, ref + Math.floor(rand() * (x.react + 1))));
    }
    at.set(t, x);
    prevFree = trial(a.states, t, x.o).free;
  }
  let s = started(a.track, seed);
  // Every obstacle the ghost can reach before this tick is in a.list (analyseRun stops 300 ticks early).
  const end = a.states.length - 300;
  for (let k = 0; k < end && s.phase !== 'over'; k++) {
    const x = at.get(s.phaseTicks);
    let intents: ChaseIntent[] = [];
    if (x) {
      intents = intent(s, actionFor(x.o));
      actions.push({ id: x.o.id, tick: s.phaseTicks });
    }
    s = step(s, intents).state;
  }
  return { state: s, actions };
}
