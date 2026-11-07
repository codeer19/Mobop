import {
  buildCourt,
  createMatch,
  step,
  TICK_HZ,
  type Court,
  type Intent,
  type SimState,
} from '@mobop/sim';
import type { GameStateSource, RenderFrame, TimedEvent } from '../net/contract.js';
import { botIntent } from './local-bot.js';

export const PRACTICE_PLAYER_ID = 'practice-you';
export const PRACTICE_BOT_ID = 'practice-bot';
/** Never simulate more than this many ticks per sample (tab was hidden, debugger...). */
const MAX_CATCH_UP_TICKS = 12;

export interface LocalGameOptions {
  /** This phone's physical size; the invisible bot phone gets the same size. */
  widthMm: number;
  heightMm: number;
  seed?: number;
  pointsToWin?: number;
  matchSeconds?: number;
  /** false = no bot (default true). */
  bot?: boolean;
}

/**
 * Practice mode: runs @mobop/sim in the browser on a 2-phone court (you = coral, bot = cyan).
 * Implements the same GameStateSource the network layer provides, so the court scene cannot tell
 * the difference. sample() advances the sim in fixed 1/60 s steps from the caller's clock.
 */
export class LocalGameSource implements GameStateSource {
  private readonly courtValue: Court;
  private state: SimState;
  private prevBall: SimState['ball'];
  private lastMs: number | null = null;
  private accMs = 0;
  private pending: Intent[] = [];
  private events: TimedEvent[] = [];
  private lastFrame: RenderFrame | null = null;

  constructor(private readonly opts: LocalGameOptions) {
    this.courtValue = buildCourt([
      { playerId: PRACTICE_PLAYER_ID, team: 0, widthMm: opts.widthMm, heightMm: opts.heightMm },
      { playerId: PRACTICE_BOT_ID, team: 1, widthMm: opts.widthMm, heightMm: opts.heightMm },
    ]);
    this.state = this.newMatch();
    this.prevBall = this.state.ball;
  }

  /** Start a fresh match (rematch in practice). */
  restart(): void {
    this.state = this.newMatch();
    this.prevBall = this.state.ball;
    this.pending = [];
    this.events = [];
    this.lastMs = null;
    this.accMs = 0;
    this.lastFrame = null;
  }

  sample(nowMs: number): RenderFrame | null {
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
    const alpha = Math.min(1, this.accMs / stepMs);
    const s = this.state;
    const b = s.ball;
    const p = this.prevBall;
    this.lastFrame = frameOf(s, Math.max(0, s.tick - 1 + alpha), {
      x: p.x + (b.x - p.x) * alpha,
      y: p.y + (b.y - p.y) * alpha,
      vx: b.vx,
      vy: b.vy,
    });
    return this.lastFrame;
  }

  /** The current authoritative sim state as a frame (no interpolation, no clock advance). */
  latest(): RenderFrame {
    const s = this.state;
    return frameOf(s, s.tick, { ...s.ball });
  }

  /** The last frame returned by sample() (debug hook). */
  lastSampled(): RenderFrame | null {
    return this.lastFrame;
  }

  /** Current authoritative sim state (tests, debug). */
  simState(): SimState {
    return this.state;
  }

  drainEvents(): TimedEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  court(): Court {
    return this.courtValue;
  }

  localPlayerId(): string {
    return PRACTICE_PLAYER_ID;
  }

  flick(input: { touchX: number; touchY: number; vx: number; vy: number }): void {
    this.pending.push({ kind: 'flick', playerId: PRACTICE_PLAYER_ID, ...input, renderTick: this.state.tick });
  }

  tap(input: { touchX: number; touchY: number }): void {
    this.pending.push({ kind: 'tap', playerId: PRACTICE_PLAYER_ID, ...input, renderTick: this.state.tick });
  }

  /** Advance exactly one tick: queued player intents first, then the bot. Exposed for tests. */
  advance(): void {
    const intents = this.pending;
    this.pending = [];
    const bot = this.opts.bot === false ? null : botIntent(this.state, PRACTICE_BOT_ID);
    if (bot) intents.push(bot);
    this.prevBall = this.state.ball;
    const r = step(this.state, intents);
    this.state = r.state;
    for (const event of r.events) this.events.push({ tick: r.state.tick, event });
  }

  private newMatch(): SimState {
    return createLocalMatch(this.courtValue, this.opts);
  }
}

function createLocalMatch(court: Court, o: LocalGameOptions): SimState {
  return createMatch(court, {
    seed: o.seed ?? 1,
    ...(o.pointsToWin !== undefined ? { pointsToWin: o.pointsToWin } : {}),
    ...(o.matchSeconds !== undefined ? { matchSeconds: o.matchSeconds } : {}),
  });
}

function frameOf(s: SimState, tick: number, ball: SimState['ball']): RenderFrame {
  return {
    tick,
    ball,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    score: [s.score[0], s.score[1]],
    serving: s.serving,
    touches: { ...s.touches },
    clockTicks: s.clockTicks,
    goldenPoint: s.goldenPoint,
    winner: s.winner,
    mood: s.mood,
  };
}
