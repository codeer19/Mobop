import { COUNTDOWN_SECONDS, COUNTDOWN_TICKS, HANDOFF_GRACE_TICKS, MM_PER_METRE, TICK_HZ } from './constants.js';
import { planNext } from './generator.js';
import { obstacleHitbox } from './hitbox.js';
import { trackSpeedAt } from './pace.js';
import { advanceTick, applyJump, applySlide, type Body } from './physics.js';
import { dropBehindMm } from './rules.js';
import { controlSlotAt, runStartX } from './track.js';
import type { ChaseEvent, ChaseIntent, ChaseState, ChaseStepResult, Obstacle, RunOptions, Track } from './types.js';

/** CONTRACT. Shared score: whole metres run (1 m = MM_PER_METRE world mm). */
export function scoreMetres(distanceMm: number): number {
  return Math.floor(distanceMm / MM_PER_METRE);
}

interface Gen {
  obstacles: Obstacle[];
  rng: number;
  nextObstacleId: number;
  spawnedTo: number;
}

/** Every new obstacle's right edge lies beyond spawnedTo minus this (spawnedTo: see planNext). */
const SPAWN_SLACK_MM = 10;

/**
 * Generate obstacles while the newest one, drawn at wrapX, would still sit fully behind (left of) every
 * obstacle that is still alive and dropBehindMm behind the ghost. So every phone ahead already shows its
 * obstacles, and no new obstacle ever appears on a spot that is still in use one loop earlier.
 */
function refill(s: Gen, track: Track, ghostX: number): void {
  for (;;) {
    let minX0 = ghostX - dropBehindMm(track);
    for (const o of s.obstacles) minX0 = Math.min(minX0, obstacleHitbox(o, track).x0);
    // The next obstacle ends beyond spawnedTo - SPAWN_SLACK_MM, so nothing can be committed yet (cheap exit).
    if (s.spawnedTo - SPAWN_SLACK_MM - track.length >= minX0 - 1) return;
    const plan = planNext(track, s.spawnedTo, s.rng, s.nextObstacleId);
    const newest = plan.obstacles[plan.obstacles.length - 1]!;
    if (obstacleHitbox(newest, track).x1 - track.length >= minX0 - 1) return;
    // Copies: plans are memoised and shared between runs; states never share obstacle objects across runs.
    for (const o of plan.obstacles) s.obstacles.push({ ...o });
    s.rng = plan.rng;
    s.nextObstacleId = plan.nextId;
    s.spawnedTo = plan.spawnedTo;
  }
}

/** CONTRACT. A fresh run: countdown, ghost on the ground on phone 1, first obstacles generated. */
export function createRun(track: Track, opts: RunOptions): ChaseState {
  if (!Number.isFinite(opts.seed)) throw new Error('createRun: seed must be a finite number');
  const x = runStartX(track);
  const gen: Gen = { obstacles: [], rng: opts.seed >>> 0, nextObstacleId: 1, spawnedTo: x };
  refill(gen, track, x);
  return {
    track,
    tick: 0,
    phase: 'countdown',
    phaseTicks: 0,
    paused: false,
    rng: gen.rng,
    ghost: { x, y: track.floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false },
    speed: trackSpeedAt(track, 0),
    distance: 0,
    obstacles: gen.obstacles,
    nextObstacleId: gen.nextObstacleId,
    spawnedTo: gen.spawnedTo,
    activeSlot: controlSlotAt(track, x),
    graceSlot: null,
    graceUntil: 0,
    crashedInto: null,
  };
}

/** CONTRACT. Pause or resume. While paused, step() changes nothing. */
export function setPaused(state: ChaseState, paused: boolean): ChaseState {
  return state.paused === paused ? state : { ...state, paused };
}

function mayControl(state: ChaseState, playerId: string): boolean {
  const rects = state.track.rects;
  if (rects[state.activeSlot]?.playerId === playerId) return true;
  return state.graceSlot !== null && state.tick < state.graceUntil && rects[state.graceSlot]?.playerId === playerId;
}

/**
 * CONTRACT. Advance exactly one tick (1/60 s). Pure: never mutates `state` (nested objects are replaced,
 * never changed; the track is shared). Intents are applied in order before the motion, and only from the
 * phone in control (or the previous phone during the handoff grace). Paused: same state, no events.
 * Countdown and 'over': intents are ignored; after 'over' only phaseTicks advances.
 */
export function step(state: ChaseState, intents: readonly ChaseIntent[]): ChaseStepResult {
  if (state.paused) return { state, events: [] };
  const events: ChaseEvent[] = [];
  if (state.phase === 'over') {
    return { state: { ...state, phaseTicks: state.phaseTicks + 1 }, events };
  }
  if (state.phase === 'countdown') {
    if (state.phaseTicks % TICK_HZ === 0) {
      events.push({ type: 'countdown', secondsLeft: COUNTDOWN_SECONDS - state.phaseTicks / TICK_HZ });
    }
    const phaseTicks = state.phaseTicks + 1;
    if (phaseTicks >= COUNTDOWN_TICKS) {
      events.push({ type: 'go' });
      return { state: { ...state, tick: state.tick + 1, phase: 'run', phaseTicks: 0 }, events };
    }
    return { state: { ...state, tick: state.tick + 1, phaseTicks }, events };
  }
  return runTick(state, intents, events);
}

function runTick(state: ChaseState, intents: readonly ChaseIntent[], events: ChaseEvent[]): ChaseStepResult {
  const track = state.track;
  const b: Body = { ...state.ghost, distance: state.distance };
  for (const intent of intents) {
    if (!mayControl(state, intent.playerId)) continue;
    if (intent.kind === 'jump') {
      if (applyJump(b)) events.push({ type: 'jump', x: b.x });
    } else if (applySlide(b) === 'slide') {
      events.push({ type: 'slide', x: b.x });
    }
  }
  const out = advanceTick(b, state.speed, track.floorY, state.obstacles);
  if (out.landed) {
    events.push({ type: 'land', x: b.x });
    if (out.slideOnLanding) events.push({ type: 'slide', x: b.x });
  }
  const { distance, ...ghostFields } = b;
  const tick = state.tick + 1;
  if (out.crash) {
    const o = out.crash;
    events.push({ type: 'crash', x: b.x, obstacleId: o.id, kind: o.kind, slot: state.activeSlot });
    events.push({ type: 'runEnd', distance });
    return {
      state: {
        ...state,
        tick,
        phase: 'over',
        phaseTicks: 0,
        ghost: { ...ghostFields, state: 'crash', stateTicks: 0, vy: 0, fastFall: false },
        distance,
        crashedInto: o.id,
      },
      events,
    };
  }
  let { activeSlot, graceSlot, graceUntil } = state;
  const slot = controlSlotAt(track, b.x);
  if (slot !== activeSlot) {
    events.push({ type: 'handoff', from: activeSlot, to: slot });
    graceSlot = activeSlot;
    graceUntil = tick + HANDOFF_GRACE_TICKS;
    activeSlot = slot;
  }
  const dB = dropBehindMm(track);
  const gen: Gen = {
    obstacles: state.obstacles.filter((o) => obstacleHitbox(o, track).x1 >= b.x - dB),
    rng: state.rng,
    nextObstacleId: state.nextObstacleId,
    spawnedTo: state.spawnedTo,
  };
  refill(gen, track, b.x);
  return {
    state: {
      ...state,
      tick,
      phaseTicks: state.phaseTicks + 1,
      ghost: ghostFields,
      distance,
      speed: trackSpeedAt(track, distance),
      obstacles: gen.obstacles,
      rng: gen.rng,
      nextObstacleId: gen.nextObstacleId,
      spawnedTo: gen.spawnedTo,
      activeSlot,
      graceSlot,
      graceUntil,
    },
    events,
  };
}
