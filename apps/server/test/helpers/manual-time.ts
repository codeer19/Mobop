import type { TimerHandle, Timers } from '../../src/deps.js';

interface Pending {
  id: number;
  at: number;
  fn: () => void;
}

/** Deterministic clock + timers for unit tests. */
export class ManualTime implements Timers {
  t = 0;
  private seq = 0;
  private pending: Pending[] = [];

  readonly now = (): number => this.t;

  setTimeout(fn: () => void, ms: number): TimerHandle {
    const p: Pending = { id: ++this.seq, at: this.t + Math.max(0, ms), fn };
    this.pending.push(p);
    return p;
  }

  clearTimeout(handle: TimerHandle): void {
    this.pending = this.pending.filter((p) => p !== handle);
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Advance time, firing due timers in order. `wakeGranularity` simulates coarse OS timers. */
  advance(ms: number, wakeGranularity = 0): void {
    const target = this.t + ms;
    for (;;) {
      this.pending.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.pending[0];
      if (!next) break;
      const at = wakeGranularity > 0 ? Math.ceil(next.at / wakeGranularity) * wakeGranularity : next.at;
      if (at > target) break;
      this.pending.shift();
      this.t = Math.max(this.t, at);
      next.fn();
    }
    this.t = target;
  }
}
