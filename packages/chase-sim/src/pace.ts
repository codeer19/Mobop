/**
 * Per-track forward speed (decision 0008 amendment, option A: per-track speed cap).
 *
 * With relay control a phone keeps the ghost for only (width + gap) / speed seconds. Every obstacle's whole
 * action window must lie inside one phone's control period, and its latest action must come >= reaction(d)
 * after that phone got control. Above some speed this is impossible on a given phone, so the speed is
 * capped per track: trackSpeedAt(track, d) = min(speedAt(d), vMax(track, reaction(d))), where vMax is the
 * highest speed at which EVERY phone can still host each PACE_KINDS obstacle (computed with the real
 * physics through windowOffsets, tabulated at PACE_SAMPLES reaction values and interpolated).
 */
import {
  EDGE_MARGIN_MM,
  MIN_WINDOW_TICKS,
  OBSTACLES,
  PACE_KINDS,
  PACE_SAFETY_TICKS,
  PACE_SAMPLES,
  REACTION_END_S,
  REACTION_START_S,
  SPEED_FLOOR,
  SPEED_MAX,
  SPEED_START,
  TICK_HZ,
} from './constants.js';
import { reactionAt, speedAt } from './physics.js';
import { dropBehindMm, entryZoneMm } from './rules.js';
import type { Track } from './types.js';
import { windowOffsets } from './window.js';

/** Can every phone host every PACE_KINDS obstacle at constant speed v with reaction R? */
export function paceFeasible(track: Track, v: number, reactionS: number): boolean {
  const tick = v / TICK_HZ;
  const margin = PACE_SAFETY_TICKS * tick;
  const dB = dropBehindMm(track);
  const multi = track.rects.length > 1;
  for (const kind of PACE_KINDS) {
    const w = windowOffsets(kind, v);
    if (!w || w.l - w.e < MIN_WINDOW_TICKS * tick) return false;
    const hb = OBSTACLES[kind].hitbox;
    // Visible early enough: the latest action comes >= reaction after the obstacle can appear (one loop ahead).
    if (w.l - hb.x1 + track.length - dB - 1.01 < reactionS * v + margin) return false;
    for (const r of track.rects) {
      const hs = r.x - track.gapMm / 2;
      let lo = r.x + Math.max(EDGE_MARGIN_MM, entryZoneMm(v, r.w)) - hb.x0;
      if (multi) lo = Math.max(lo, hs + reactionS * v + margin - w.l, hs + margin - w.e);
      const hi = r.x + r.w - EDGE_MARGIN_MM - hb.x1;
      if (lo > hi) return false;
    }
  }
  return true;
}

function vMax(track: Track, reactionS: number): number {
  if (paceFeasible(track, SPEED_MAX, reactionS)) return SPEED_MAX;
  // Feasibility is monotone above the speeds at which the windows themselves get too short, so find a
  // feasible lower bound first (from SPEED_START down), then bisect upwards.
  let lo = SPEED_START;
  while (lo > SPEED_FLOOR && !paceFeasible(track, lo, reactionS)) lo -= 2;
  if (lo <= SPEED_FLOOR) return SPEED_FLOOR;
  let hi = SPEED_MAX;
  while (hi - lo > 0.5) {
    const mid = Math.round(lo + hi) / 2; // multiples of 0.5 mm/s
    if (paceFeasible(track, mid, reactionS)) lo = mid;
    else hi = mid;
  }
  return lo;
}

interface Pace {
  /** vs[i] = vMax at reaction REACTION_START_S + (REACTION_END_S - REACTION_START_S) * i / (n - 1). */
  vs: number[];
}

const paces = new WeakMap<Track, Pace>();

function paceFor(track: Track): Pace {
  let p = paces.get(track);
  if (p) return p;
  const vs: number[] = [];
  for (let i = 0; i < PACE_SAMPLES; i++) {
    vs.push(vMax(track, REACTION_START_S + ((REACTION_END_S - REACTION_START_S) * i) / (PACE_SAMPLES - 1)));
  }
  // Conservative monotone table (a later sample never allows less than an earlier one).
  for (let i = vs.length - 2; i >= 0; i--) vs[i] = Math.min(vs[i]!, vs[i + 1]!);
  p = { vs };
  paces.set(track, p);
  return p;
}

/** Highest speed this track allows at reaction time R (s), interpolated from the table. */
function capAtReaction(track: Track, reactionS: number): number {
  const { vs } = paceFor(track);
  const t = ((REACTION_START_S - reactionS) / (REACTION_START_S - REACTION_END_S)) * (vs.length - 1);
  const c = Math.min(vs.length - 1, Math.max(0, t));
  const i = Math.min(vs.length - 2, Math.floor(c));
  const f = c - i;
  return vs[i]! + (vs[i + 1]! - vs[i]!) * f;
}

/** Top forward speed of this track (mm/s), reached at the end of the ramp. */
export function speedCapFor(track: Track): number {
  return capAtReaction(track, REACTION_END_S);
}

/**
 * Forward speed (mm/s) on this track after running `distanceMm`. Monotonic in distance, at most SPEED_MAX
 * and at most the track cap. This is the speed step() uses (ChaseState.speed).
 */
export function trackSpeedAt(track: Track, distanceMm: number): number {
  return Math.min(speedAt(distanceMm), capAtReaction(track, reactionAt(distanceMm)));
}
