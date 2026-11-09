import { TICK_HZ, buildTrack, createRun, step, type ChaseIntent, type ChaseState, type Track } from '@mobop/chase-sim';
import type { ChaseFrame, ChaseStateSource, ChaseTimedEvent } from '../net/contract.js';

export const PRACTICE_CHASE_ID = 'practice-you';
/** Never simulate more than this many ticks per sample (tab was hidden, debugger...). */
const MAX_CATCH_UP_TICKS = 12;

export interface LocalChaseOptions {
  widthMm: number;
  heightMm: number;
  seed?: number;
}

/**
 * Solo Ghost Chase (`?practice=chase`): runs @mobop/chase-sim in the browser on a one-phone track that
 * loops onto itself. Implements the same ChaseStateSource as the network layer. sample() advances the
 * run in fixed 1/60 s steps from the caller's clock and interpolates between the last two ticks.
 */
export class LocalChaseSource implements ChaseStateSource {
  private readonly trackValue: Track;
  private state: ChaseState;
  private prev: ChaseState;
  private lastMs: number | null = null;
  private accMs = 0;
  private pending: ChaseIntent[] = [];
  private events: ChaseTimedEvent[] = [];
  private best = 0;
  private runs = 0;

  constructor(private readonly opts: LocalChaseOptions) {
    this.trackValue = buildTrack([{ playerId: PRACTICE_CHASE_ID, widthMm: opts.widthMm, heightMm: opts.heightMm }]);
    this.state = this.newRun();
    this.prev = this.state;
  }

  /** A fresh run (PLAY AGAIN). The best distance is kept. */
  restart(): void {
    this.runs++;
    this.state = this.newRun();
    this.prev = this.state;
    this.pending = [];
    this.events = [];
    this.lastMs = null;
    this.accMs = 0;
  }

  sample(nowMs: number): ChaseFrame {
    if (this.lastMs === null) this.lastMs = nowMs;
    this.accMs += Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    const stepMs = 1000 / TICK_HZ;
    let n = 0;
    while (this.accMs >= stepMs && n < MAX_CATCH_UP_TICKS) {
      this.advance();
      this.accMs -= stepMs;
      n++;
    }
    if (n === MAX_CATCH_UP_TICKS) this.accMs = 0;
    const k = Math.min(1, this.accMs / stepMs);
    const s = this.state;
    const p = this.prev;
    const f = frameOf(s, Math.max(0, s.tick - 1 + k), this.best);
    if (p.phase === s.phase) {
      f.ghost.x = p.ghost.x + (s.ghost.x - p.ghost.x) * k;
      f.ghost.y = p.ghost.y + (s.ghost.y - p.ghost.y) * k;
      f.distance = p.distance + (s.distance - p.distance) * k;
    }
    return f;
  }

  latest(): ChaseFrame {
    return frameOf(this.state, this.state.tick, this.best);
  }

  drainEvents(): ChaseTimedEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  track(): Track {
    return this.trackValue;
  }

  localPlayerId(): string {
    return PRACTICE_CHASE_ID;
  }

  localSlot(): number {
    return 0;
  }

  jump(): void {
    this.pending.push({ kind: 'jump', playerId: PRACTICE_CHASE_ID });
  }

  slide(): void {
    this.pending.push({ kind: 'slide', playerId: PRACTICE_CHASE_ID });
  }

  /** Current sim state (tests). */
  simState(): ChaseState {
    return this.state;
  }

  /** Advance exactly one tick with the queued intents. Exposed for tests. */
  advance(): void {
    const intents = this.pending;
    this.pending = [];
    this.prev = this.state;
    const r = step(this.state, intents);
    this.state = r.state;
    for (const event of r.events) {
      if (event.type === 'runEnd') this.best = Math.max(this.best, event.distance);
      this.events.push({ tick: r.state.tick, event });
    }
  }

  private newRun(): ChaseState {
    return createRun(this.trackValue, { seed: (this.opts.seed ?? 1) + this.runs * 7919 });
  }
}

function frameOf(s: ChaseState, tick: number, best: number): ChaseFrame {
  return {
    tick,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    ghost: { ...s.ghost },
    speed: s.speed,
    distance: s.distance,
    obstacles: s.obstacles,
    activeSlot: s.activeSlot,
    graceSlot: s.tick < s.graceUntil ? s.graceSlot : null,
    crashedInto: s.crashedInto,
    best: Math.max(best, s.phase === 'over' ? s.distance : 0),
  };
}
