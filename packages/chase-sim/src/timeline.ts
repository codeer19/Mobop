/**
 * The run timeline of a track: where a ghost that is free (running on the ground) is at every run tick.
 * The ghost's x and distance never depend on jumps or slides, so this is exact: run tick k is the state
 * with phase 'run' and phaseTicks k, and step() computes bit-identical x values (same arithmetic, same speed
 * function). Built lazily and memoised per track.
 */
import { GHOST_RUN_HITBOX, OBSTACLES } from './constants.js';
import { obstacleHitbox } from './hitbox.js';
import { trackSpeedAt } from './pace.js';
import { advanceTick, applyJump, applySlide, type Body } from './physics.js';
import { controlSlotAt, runStartX } from './track.js';
import type { Obstacle, Track } from './types.js';
import { BACK_MM } from './window.js';

export class RunTimeline {
  private readonly xs: number[];
  private readonly ds: number[];
  constructor(private readonly track: Track) {
    this.xs = [runStartX(track)];
    this.ds = [0];
  }

  private extend(k: number): void {
    while (this.xs.length <= k) {
      const b = this.body(this.xs.length - 1);
      advanceTick(b, trackSpeedAt(this.track, b.distance), this.track.floorY, []);
      this.xs.push(b.x);
      this.ds.push(b.distance);
    }
  }

  x(k: number): number {
    this.extend(k);
    return this.xs[k]!;
  }

  /** A fresh free ghost (running on the ground) at the start of run tick k. */
  body(k: number): Body {
    if (k >= this.xs.length) this.extend(k);
    return {
      x: this.xs[k]!, y: this.track.floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false,
      distance: this.ds[k]!,
    };
  }

  /** First run tick at which the ghost anchor is at or beyond x (0 if x is behind the start). */
  tickAtX(x: number): number {
    while (this.xs[this.xs.length - 1]! < x) this.extend(this.xs.length + 64);
    let lo = 0;
    let hi = this.xs.length - 1;
    if (this.xs[0]! >= x) return 0;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.xs[mid]! >= x) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  /** Index of the phone in control during run tick k (step() uses the same function). */
  owner(k: number): number {
    return controlSlotAt(this.track, this.x(k));
  }

  /** First run tick of the control period that contains tick k (0 for the first period and on 1 phone). */
  periodStart(k: number): number {
    if (this.track.rects.length < 2) return 0;
    const o = this.owner(k);
    while (k > 0 && this.owner(k - 1) === o) k--;
    return k;
  }
}

const timelines = new WeakMap<Track, RunTimeline>();

export function timelineFor(track: Track): RunTimeline {
  let t = timelines.get(track);
  if (!t) {
    t = new RunTimeline(track);
    timelines.set(track, t);
  }
  return t;
}

/** Feasible action ticks for one obstacle on the run timeline (run ticks, see RunTimeline). */
export interface ObstacleWindow {
  /** Earliest run tick at which the needed action (jump / slide) by a free ghost clears the obstacle. */
  earliest: number;
  /** Latest such tick. Every tick in between also clears (the window is contiguous). */
  latest: number;
  /** First run tick during which a ghost that never acts would hit it. */
  contact: number;
  /** After acting at `latest`: first run tick at which the ghost is past it, on the ground and not sliding. */
  freeAfterLatest: number;
}

interface Trial {
  clears: boolean;
  free: number;
}

function trial(track: Track, tl: RunTimeline, k: number, o: Obstacle): Trial {
  const b = tl.body(k);
  if (OBSTACLES[o.kind].ground) applyJump(b);
  else applySlide(b);
  const x1 = obstacleHitbox(o, track).x1;
  let passed = false;
  for (let i = 0; i < 600; i++) {
    if (advanceTick(b, trackSpeedAt(track, b.distance), track.floorY, [o]).crash) return { clears: false, free: -1 };
    if (!passed && b.x + BACK_MM > x1) passed = true;
    if (passed && b.onGround && b.state === 'run') return { clears: true, free: k + i + 1 };
  }
  return { clears: false, free: -1 };
}

const MAX_LOOKBACK_TICKS = 150;

/** Exact action window of `o` on this track's run timeline, or null when no action clears it. */
export function computeWindow(track: Track, o: Obstacle): ObstacleWindow | null {
  const tl = timelineFor(track);
  const hb = obstacleHitbox(o, track);
  let k = Math.max(0, tl.tickAtX(hb.x0 - GHOST_RUN_HITBOX.x1 - 8) - 1);
  let contact = -1;
  for (let i = 0; i < 400; i++, k++) {
    const b = tl.body(k);
    if (advanceTick(b, trackSpeedAt(track, b.distance), track.floorY, [o]).crash) {
      contact = k;
      break;
    }
  }
  if (contact < 0) return null;
  let latest = -1;
  let free = -1;
  for (let j = contact - 1; j >= 0 && j >= contact - MAX_LOOKBACK_TICKS; j--) {
    const t = trial(track, tl, j, o);
    if (t.clears) {
      latest = j;
      free = t.free;
      break;
    }
  }
  if (latest < 0) return null;
  let earliest = latest;
  while (earliest > 0 && trial(track, tl, earliest - 1, o).clears) earliest--;
  return { earliest, latest, contact, freeAfterLatest: free };
}

const windows = new WeakMap<Track, Map<string, ObstacleWindow | null>>();

/** CONTRACT-adjacent helper: memoised computeWindow (exported for tests, the lab and client hints). */
export function obstacleWindow(track: Track, o: Pick<Obstacle, 'kind' | 'x'>): ObstacleWindow | null {
  let m = windows.get(track);
  if (!m) {
    m = new Map();
    windows.set(track, m);
  }
  const key = `${o.kind}|${o.x}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  const w = computeWindow(track, { id: 0, kind: o.kind, x: o.x });
  if (m.size >= 2048) m.clear();
  m.set(key, w);
  return w;
}
