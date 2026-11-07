import { TICK_HZ } from '@mobop/sim';

/** One clock:ping round trip, all times in ms. */
export interface ClockSample {
  /** Client time when the ping was sent. */
  t0: number;
  /** Client time when the ack arrived. */
  t1: number;
  /** Server time stamped in the ack. */
  serverTime: number;
  /** Server sim tick stamped in the ack. */
  tick: number;
}

export interface ClockSyncOptions {
  /** How many recent samples to remember. */
  window?: number;
  /** How many of the lowest-RTT samples feed the estimate. */
  best?: number;
}

interface Measured {
  rtt: number;
  offset: number;
  sample: ClockSample;
}

/**
 * Estimates `serverTime - clientTime` from clock:ping round trips (NTP style).
 * Assumes symmetric latency: the server stamped its time halfway through the round trip.
 * Only the lowest-RTT samples are used, because a slow round trip has the widest error bound (±rtt/2).
 * The offset is the median of those samples, so one odd sample cannot move it.
 */
export class ClockSync {
  private readonly window: number;
  private readonly best: number;
  private samples: Measured[] = [];
  private cachedOffset: number | null = null;
  private cachedRtt: number | null = null;
  private latestTick: ClockSample | null = null;

  constructor(opts: ClockSyncOptions = {}) {
    this.window = Math.max(1, opts.window ?? 20);
    this.best = Math.max(1, opts.best ?? 5);
  }

  add(sample: ClockSample): void {
    const rtt = sample.t1 - sample.t0;
    if (!Number.isFinite(rtt) || rtt < 0) return;
    const offset = sample.serverTime - (sample.t0 + rtt / 2);
    this.samples.push({ rtt, offset, sample });
    if (this.samples.length > this.window) this.samples.shift();
    this.latestTick = sample;

    const lowest = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, this.best);
    this.cachedOffset = median(lowest.map((m) => m.offset));
    this.cachedRtt = median(this.samples.map((m) => m.rtt));
  }

  /** Forget everything (new connection: the server may have restarted with a new time base). */
  reset(): void {
    this.samples = [];
    this.cachedOffset = null;
    this.cachedRtt = null;
    this.latestTick = null;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  /** serverTime − clientTime in ms, or null before the first sample. */
  offset(): number | null {
    return this.cachedOffset;
  }

  /** Median round-trip time in ms over the window. */
  rtt(): number | null {
    return this.cachedRtt;
  }

  /** Estimated server time for a client time. */
  serverTimeAt(clientNow: number): number | null {
    return this.cachedOffset === null ? null : clientNow + this.cachedOffset;
  }

  /**
   * Estimated server sim tick for a client time, from the latest ping's tick anchor at TICK_HZ.
   * Coarse: the server tick stops while a match is paused or between matches. Rendering uses the
   * snapshot anchors in the interpolator instead; this is for diagnostics and pre-snapshot use.
   */
  tickAt(clientNow: number): number | null {
    const serverNow = this.serverTimeAt(clientNow);
    const anchor = this.latestTick;
    if (serverNow === null || !anchor) return null;
    return anchor.tick + ((serverNow - anchor.serverTime) * TICK_HZ) / 1000;
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid] ?? 0;
  return ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}
