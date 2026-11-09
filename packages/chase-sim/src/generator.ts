/**
 * Obstacle generator. planNext is a pure function of (track, previous obstacle, rng, nextObstacleId): the
 * same inputs always give the same obstacle, so the tick at which step() commits it changes nothing.
 *
 * Every obstacle o passes checkPlacement (exact, on the run timeline, real physics):
 * - its hitbox lies inside one phone, EDGE_MARGIN_MM from both edges (never in a gap), and outside the
 *   entry-safe zone after the phone's left edge;
 * - hitbox gap to the previous obstacle >= minSpacingMm;
 * - action window [earliest, latest] (ticks at which a jump / slide clears it) has >= MIN_WINDOW_TICKS ticks;
 * - chain: earliest >= the tick the ghost is free after the LATEST action for the previous obstacle, and
 *   latest - that tick >= reaction(d). So bots acting at the earliest, the latest or any tick in between
 *   always survive;
 * - handoff: the whole window lies in ONE phone's control period (between two handoffs, grace not used),
 *   and latest - start of that period >= reaction(d);
 * - visibility: latest - the tick the obstacle surely appears >= reaction(d).
 *
 * Variety (seeded): random extra spacing (EXTRA_FRAC of the minimum, narrowing), occasional calm
 * stretches, a random spot inside the chosen phone's free interval, uniform kind choice over the unlocked
 * kinds, and ground-then-overhead pairs later on.
 */
import {
  CALM_CHANCE,
  CALM_MAX_S,
  CALM_MIN_S,
  CALM_UNLOCK_MM,
  EDGE_MARGIN_MM,
  FIRST_OBSTACLE_S,
  JITTER_FRAC,
  JUMP_AIRTIME_S,
  MIN_WINDOW_TICKS,
  OBSTACLES,
  OBSTACLE_KINDS,
  PAIR_UNLOCK_MM,
  PLACE_STEP_MM,
  SLIDE_TICKS,
  TICK_HZ,
} from './constants.js';
import { obstacleHitbox } from './hitbox.js';
import { trackSpeedAt } from './pace.js';
import { extraFracAt, pairChanceAt, reactionAt, skipChanceAt, speedAt } from './physics.js';
import { nextRandom } from './rng.js';
import { commitBoundX, dropBehindMm, entryZoneMm } from './rules.js';
import { obstacleWindow, timelineFor } from './timeline.js';
import { runStartX, slotAt, wrapX } from './track.js';
import type { Obstacle, ObstacleKind, Track } from './types.js';
import { BACK_MM, windowOffsets, type WindowOffsets } from './window.js';

export { entryZoneMm } from './rules.js';

/** Ticks after an action until the ghost is surely free again (jump airtime / slide length + 2). */
export const FREE_AFTER_TICKS = SLIDE_TICKS + 2;

/**
 * Minimum gap between the previous obstacle's right edge and the next one's left edge:
 * speed * (jump airtime + reaction), with the track's speed when `track` is given.
 */
export function minSpacingMm(distanceAtNext: number, track?: Track): number {
  const v = track ? trackSpeedAt(track, distanceAtNext) : speedAt(distanceAtNext);
  return v * (JUMP_AIRTIME_S + reactionAt(distanceAtNext));
}

/** Reaction time in whole ticks (rounded up) at this run distance. */
export function reactionTicks(distanceMm: number): number {
  return Math.ceil(reactionAt(distanceMm) * TICK_HZ - 1e-9);
}

export interface Plan {
  obstacles: Obstacle[];
  rng: number;
  nextId: number;
  spawnedTo: number;
}

/** Unwrapped left edge and width of the phone that contains (or, in a gap, follows) unwrapped x. */
function phoneAt(track: Track, x: number): { left: number; w: number } {
  const wx = wrapX(track, x);
  const base = x - wx;
  const i = slotAt(track, wx);
  const r = track.rects[i]!;
  const last = track.rects[track.rects.length - 1]!;
  const nextLoop = i === 0 && wx >= last.x + last.w;
  return { left: base + (nextLoop ? track.length : 0) + r.x, w: r.w };
}

/**
 * Why `o` (placed after `prev`, or as the first obstacle when prev is null) breaks a generator rule, or
 * null when it is fine. Exported for tests and the lab.
 */
export function checkPlacement(track: Track, o: Obstacle, prev: Obstacle | null): string | null {
  if (!prev) return check(track, o, null);
  const pw = obstacleWindow(track, prev);
  if (!pw) return 'prev-window';
  return check(track, o, { x1: obstacleHitbox(prev, track).x1, freeTick: pw.freeAfterLatest });
}

/** What the generator needs to know about the previous obstacle (null: o is the first of the run). */
interface PrevInfo {
  /** Right hitbox edge (or an upper bound of it). */
  x1: number;
  /** Run tick at which the ghost is free after the latest action for it. */
  freeTick: number;
}

/**
 * The generator continues from spawnedTo alone (the previous obstacle may already be dropped from the
 * state): spawnedTo is the ghost x at which it is free after the latest action for the previous obstacle.
 * Being past it means x + BACK_MM > its right edge, so spawnedTo + BACK_MM bounds that edge from above.
 */
function prevFromSpawnedTo(track: Track, spawnedTo: number, nextId: number): PrevInfo | null {
  if (nextId <= 1) return null;
  return { x1: spawnedTo + BACK_MM, freeTick: timelineFor(track).tickAtX(spawnedTo) };
}

function check(track: Track, o: Obstacle, prev: PrevInfo | null): string | null {
  const startX = runStartX(track);
  const d = o.x - startX;
  const v = trackSpeedAt(track, d);
  const react = reactionTicks(d);
  const hb = obstacleHitbox(o, track);
  const phone = phoneAt(track, hb.x0);
  if (hb.x0 < phone.left + EDGE_MARGIN_MM - 1e-9 || hb.x1 > phone.left + phone.w - EDGE_MARGIN_MM + 1e-9) return 'edge';
  if (hb.x0 < phone.left + entryZoneMm(v, phone.w) - 1e-9) return 'entry';
  const prevX1 = prev ? prev.x1 : startX;
  if (prev && hb.x0 - prevX1 < minSpacingMm(d, track) - 1e-9) return 'spacing';
  const w = obstacleWindow(track, o);
  if (!w || w.latest - w.earliest + 1 < MIN_WINDOW_TICKS) return 'window';
  if (prev) {
    if (w.earliest < prev.freeTick) return 'chain-earliest';
    if (w.latest - prev.freeTick < react) return 'chain-reaction';
  } else if (w.latest < Math.max(react, Math.ceil(FIRST_OBSTACLE_S * TICK_HZ))) {
    return 'first';
  }
  const tl = timelineFor(track);
  if (track.rects.length > 1) {
    const hs = tl.periodStart(w.latest);
    if (w.earliest < hs) return 'handoff-split';
    if (w.latest - hs < react) return 'handoff-reaction';
  }
  const vis = tl.tickAtX(commitBoundX(track, prevX1, o));
  if (w.latest - vis < react) return 'visibility';
  return null;
}

const MAX_TRIES_PER_PHONE = 12;

/**
 * Place a `kind` obstacle after prev: from the earliest spot every rule allows, plus slackMm, at a random
 * spot (jitter 0..1) in a phone interval that works; `skip` such phones are passed over first.
 * Null when the kind fits nowhere nearby.
 */
function place(track: Track, kind: ObstacleKind, prev: PrevInfo | null, slackMm: number, jitter: number, skip: number, id: number, maxPhones = skip + 3): Obstacle | null {
  let skipLeft = skip;
  let found: Obstacle | null = null;
  const startX = runStartX(track);
  const tl = timelineFor(track);
  const hb = OBSTACLES[kind].hitbox;
  const prevX1 = prev ? prev.x1 : startX;
  const freeX = tl.x(prev ? prev.freeTick : 0);
  const dB = dropBehindMm(track);
  const multi = track.rects.length > 1;
  const chainLo = (x: number, v: number, w: WindowOffsets): number => {
    const d = x - startX;
    const r = reactionAt(d) * v;
    const m = (2 * v) / TICK_HZ;
    let lo = Math.max(freeX + m - w.e, freeX + r + m - w.l, prevX1 + dB + 0.01 + r + m - w.l);
    if (prev) lo = Math.max(lo, prevX1 + minSpacingMm(d, track) - hb.x0);
    else lo = Math.max(lo, startX + FIRST_OBSTACLE_S * v + m - w.l);
    return lo;
  };
  // Earliest anchor the chain rules allow (independent of phones), then the random slack on top.
  const v0 = trackSpeedAt(track, prevX1 - startX);
  const w0 = windowOffsets(kind, v0);
  if (!w0) return null;
  let x = chainLo(prevX1, v0, w0) + slackMm;
  // A kind that fits on none of the next few phones is given up (placeAny tries another kind) instead of
  // leaving a long empty stretch.
  let phonesLeft = maxPhones;
  for (; phonesLeft > 0; phonesLeft--) {
    const phone = phoneAt(track, x);
    const nextPhone = phone.left + phone.w + track.gapMm - hb.x0;
    const d = x - startX;
    const v = trackSpeedAt(track, d);
    const w = windowOffsets(kind, v);
    const hi = phone.left + phone.w - EDGE_MARGIN_MM - hb.x1;
    const r = reactionAt(d) * v;
    const m = (2 * v) / TICK_HZ;
    // No window, or it cannot be visible early enough on this loop at this speed: try the next phone.
    if (w && w.l - hb.x1 + track.length - dB - 1.01 >= r + m) {
      let lo = Math.max(x, chainLo(x, v, w), phone.left + entryZoneMm(v, phone.w) - hb.x0);
      if (multi) {
        const hs = phone.left - track.gapMm / 2;
        lo = Math.max(lo, hs + r + m - w.l, hs + m - w.e);
      }
      if (lo <= hi) {
        const first = lo + jitter * JITTER_FRAC * (hi - lo);
        const tries = [first];
        for (let c = first + PLACE_STEP_MM; c <= hi && tries.length < MAX_TRIES_PER_PHONE; c += PLACE_STEP_MM) tries.push(c);
        for (let c = first - PLACE_STEP_MM; c >= lo && tries.length < MAX_TRIES_PER_PHONE * 2; c -= PLACE_STEP_MM) tries.push(c);
        const ok = tries.map((c): Obstacle => ({ id, kind, x: c })).find((o) => check(track, o, prev) === null);
        if (ok) {
          if (skipLeft === 0) return ok;
          found ??= ok;
          skipLeft--;
        }
      }
    }
    x = Math.max(x + 1, nextPhone);
  }
  return found;
}

/**
 * Try `first`, then the other allowed kinds of the same class (ground / overhead), then the rest, each in
 * rotated order starting after `first` (a kind can be too wide for a phone at the current speed).
 */
function placeAny(track: Track, kinds: readonly ObstacleKind[], first: ObstacleKind, prev: PrevInfo | null, slackMm: number, jitter: number, skip: number, id: number): Obstacle {
  const i0 = kinds.indexOf(first);
  const rotated = [...kinds.slice(i0), ...kinds.slice(0, i0)];
  const same = OBSTACLES[first].ground;
  const order = [...rotated.filter((k) => OBSTACLES[k].ground === same), ...rotated.filter((k) => OBSTACLES[k].ground !== same)];
  for (const kind of order) {
    const o = place(track, kind, prev, slackMm, jitter, skip, id);
    if (o) return o;
  }
  for (const kind of OBSTACLE_KINDS) {
    const o = place(track, kind, prev, 0, 0, 0, id, 8 * track.rects.length + 40);
    if (o) return o;
  }
  throw new Error(`chase-sim generator: no valid spot for obstacle ${id}`);
}

const memo = new WeakMap<Track, Map<string, Plan>>();
const MEMO_LIMIT = 256;

/**
 * The next obstacle, continuing from the state's generator fields. Pure; memoised per track.
 * spawnedTo = ghost x at which it is free after the latest action for the previous obstacle (the start x
 * before the first). Pairs: a ground obstacle that starts a ground-then-overhead pair advances
 * nextObstacleId by 1, every other obstacle by 2, so an EVEN nextObstacleId means "the next one is the
 * overhead half of a pair" (placed at the minimum clearable spacing). Ids stay unique and increasing.
 */
export function planNext(track: Track, spawnedTo: number, rng: number, nextId: number): Plan {
  let cache = memo.get(track);
  if (!cache) {
    cache = new Map();
    memo.set(track, cache);
  }
  const key = `${spawnedTo}|${rng}|${nextId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const plan = computePlan(track, spawnedTo, rng, nextId);
  if (cache.size >= MEMO_LIMIT) cache.clear();
  cache.set(key, plan);
  return plan;
}

function pick<T>(list: readonly T[], u: number): T {
  return list[Math.min(list.length - 1, Math.floor(u * list.length))]!;
}

function computePlan(track: Track, spawnedTo: number, rng0: number, nextId: number): Plan {
  // A fixed number of draws, so the RNG sequence does not depend on which branch is taken.
  const draws: number[] = [];
  let rng = rng0;
  for (let i = 0; i < 7; i++) {
    const r = nextRandom(rng);
    draws.push(r.value);
    rng = r.rng;
  }
  const [rPair, rKind, rSlack, rCalm, rCalmLen, rJitter, rSkip] = draws as [number, number, number, number, number, number, number];
  const startX = runStartX(track);
  const prev = prevFromSpawnedTo(track, spawnedTo, nextId);
  const d = (prev ? prev.x1 : startX) - startX;
  const unlocked = OBSTACLE_KINDS.filter((k) => OBSTACLES[k].unlockMm <= d);
  const ground = unlocked.filter((k) => OBSTACLES[k].ground);
  const overhead = unlocked.filter((k) => !OBSTACLES[k].ground);
  const v = trackSpeedAt(track, d);
  let slack = rSlack * extraFracAt(d) * minSpacingMm(d, track);
  if (d >= CALM_UNLOCK_MM && rCalm < CALM_CHANCE) slack += (CALM_MIN_S + rCalmLen * (CALM_MAX_S - CALM_MIN_S)) * v;
  const skip = rSkip < skipChanceAt(d) ? 1 : 0;
  let o: Obstacle;
  let step = 2;
  if (nextId % 2 === 0 && overhead.length > 0) {
    o = placeAny(track, overhead, pick(overhead, rKind), prev, 0, 0, 0, nextId);
    step = 1;
  } else if (d >= PAIR_UNLOCK_MM && overhead.length > 0 && rPair < pairChanceAt(d)) {
    o = placeAny(track, ground, pick(ground, rKind), prev, slack, rJitter, skip, nextId);
    step = 1;
  } else {
    o = placeAny(track, unlocked, pick(unlocked, rKind), prev, slack, rJitter, skip, nextId);
  }
  const w = obstacleWindow(track, o)!; // non-null: o passed check()
  // A pair's first half always lands on an odd id, so its second half is the even id that follows.
  return { obstacles: [o], rng, nextId: nextId + step, spawnedTo: timelineFor(track).x(w.freeAfterLatest) };
}
