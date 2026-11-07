import type { Clock, TimerHandle, Timers } from './deps.js';

export interface FixedStepLoopOptions {
  now: Clock;
  timers: Timers;
  /** Length of one step in ms (1000 / 60). */
  stepMs: number;
  onStep: () => void;
  /** If the process stalls, run at most this many catch-up steps per wake and drop the rest. */
  maxStepsPerWake?: number;
}

/**
 * Fixed-timestep loop driven by a monotonic clock and an accumulator.
 * Timer wake-ups may be late or coarse (Windows), but the number of steps always follows real time,
 * so the simulation does not drift the way a bare setInterval would.
 */
export class FixedStepLoop {
  private running = false;
  private last = 0;
  private acc = 0;
  private handle: TimerHandle | null = null;
  private steps = 0;

  constructor(private readonly o: FixedStepLoopOptions) {}

  get isRunning(): boolean {
    return this.running;
  }

  /** Total steps run since the last start(). */
  get stepCount(): number {
    return this.steps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = this.o.now();
    this.acc = 0;
    this.steps = 0;
    this.schedule(this.o.stepMs);
  }

  stop(): void {
    this.running = false;
    if (this.handle !== null) this.o.timers.clearTimeout(this.handle);
    this.handle = null;
  }

  private schedule(ms: number): void {
    // At least 1 ms: a near-zero float remainder must not cause a busy loop that never advances time.
    this.handle = this.o.timers.setTimeout(this.wake, Math.max(1, ms));
  }

  private readonly wake = (): void => {
    this.handle = null;
    if (!this.running) return;
    const t = this.o.now();
    this.acc += t - this.last;
    this.last = t;
    const max = this.o.maxStepsPerWake ?? 10;
    let n = 0;
    while (this.acc >= this.o.stepMs && n < max) {
      this.acc -= this.o.stepMs;
      n++;
      this.steps++;
      this.o.onStep();
      if (!this.running) return;
    }
    // Stalled for too long: drop the backlog instead of fast-forwarding the match.
    if (this.acc >= this.o.stepMs) this.acc %= this.o.stepMs;
    this.schedule(this.o.stepMs - this.acc);
  };
}
