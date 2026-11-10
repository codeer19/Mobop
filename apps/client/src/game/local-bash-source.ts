import { BASH_CAR_COLOURS, toSnapCar } from '@mobop/protocol';
import { TICK_HZ, buildArena, createMatch, step, type Arena, type BashIntent, type BashState, type CarColour } from '@mobop/bash-sim';
import type { BashFrame, BashStateSource, BashTimedEvent, RenderCar } from '../net/contract.js';
import { lerpAngle } from './bash-view.js';
import { BotRng, botDelay, botSwipe } from './local-bash-bot.js';

export const PRACTICE_BASH_ID = 'practice-you';
export const PRACTICE_BOT_NAMES = ['Bot 1', 'Bot 2', 'Bot 3'] as const;
const MAX_CATCH_UP_TICKS = 12;

export interface LocalBashOptions {
  widthMm: number;
  heightMm: number;
  /** Bot cars (1..3, default 2). */
  bots?: number;
  seed?: number;
  /** Match seconds before overtime (default: the sim's 90 s). */
  matchSeconds?: number;
}

export function botId(i: number): string {
  return `practice-bot-${i + 1}`;
}

/**
 * Solo Bumper Bash (`?practice=bash`): runs @mobop/bash-sim in the browser on a one-phone arena with 1..3 bot
 * cars that swipe toward the nearest opponent (with aim noise) and steer back from the rim. Implements the same
 * BashStateSource as the network layer; sample() steps the sim in fixed 1/60 s ticks from the caller's clock.
 */
export class LocalBashSource implements BashStateSource {
  private readonly arenaValue: Arena;
  private state: BashState;
  private prev: BashState;
  private lastMs: number | null = null;
  private accMs = 0;
  private pending: BashIntent[] = [];
  private events: BashTimedEvent[] = [];
  private runs = 0;
  private readonly bots: number;
  private rng: BotRng;
  private nextBotTick: number[] = [];
  private renderTick = 0;

  constructor(private readonly opts: LocalBashOptions) {
    this.bots = Math.max(1, Math.min(3, Math.round(opts.bots ?? 2)));
    this.arenaValue = buildArena([{ playerId: PRACTICE_BASH_ID, widthMm: opts.widthMm, heightMm: opts.heightMm }]);
    this.rng = new BotRng(opts.seed ?? 1);
    this.state = this.newMatch();
    this.prev = this.state;
  }

  /** PLAY AGAIN. */
  restart(): void {
    this.runs++;
    this.state = this.newMatch();
    this.prev = this.state;
    this.pending = [];
    this.events = [];
    this.lastMs = null;
    this.accMs = 0;
  }

  sample(nowMs: number): BashFrame {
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
    const f = frameOf(s, Math.max(0, s.tick - 1 + k));
    f.cars.forEach((c, i) => {
      const a = p.cars[i];
      if (!a || a.playerId !== c.playerId || a.state !== c.state) return;
      c.x = a.x + (c.x - a.x) * k;
      c.y = a.y + (c.y - a.y) * k;
      c.vx = a.vx + (c.vx - a.vx) * k;
      c.vy = a.vy + (c.vy - a.vy) * k;
      c.angle = lerpAngle(a.angle, c.angle, k);
      c.spin = a.spin + (c.spin - a.spin) * k;
    });
    this.renderTick = f.tick;
    return f;
  }

  latest(): BashFrame {
    return frameOf(this.state, this.state.tick);
  }

  drainEvents(): BashTimedEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  arena(): Arena {
    return this.arenaValue;
  }

  localPlayerId(): string {
    return PRACTICE_BASH_ID;
  }

  localSlot(): number {
    return 0;
  }

  drive(vx: number, vy: number): void {
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
    this.pending.push({ kind: 'drive', playerId: PRACTICE_BASH_ID, vx, vy });
  }

  /** Current sim state (tests). */
  simState(): BashState {
    return this.state;
  }

  /** The render tick of the last sample() (tests). */
  lastRenderTick(): number {
    return this.renderTick;
  }

  /** Advance exactly one tick with the queued intents and the bots' swipes. Exposed for tests. */
  advance(): void {
    const intents = this.pending;
    this.pending = [];
    const s = this.state;
    s.cars.forEach((c, i) => {
      if (i === 0) return;
      const due = this.nextBotTick[i] ?? 0;
      if (s.tick < due) return;
      this.nextBotTick[i] = s.tick + botDelay(this.rng);
      const v = botSwipe(s, c, this.rng);
      if (v) intents.push({ kind: 'drive', playerId: c.playerId, vx: v.vx, vy: v.vy });
    });
    this.prev = s;
    const r = step(s, intents);
    this.state = r.state;
    for (const event of r.events) this.events.push({ tick: r.state.tick, event });
  }

  private newMatch(): BashState {
    const players: { playerId: string; colour: CarColour }[] = [{ playerId: PRACTICE_BASH_ID, colour: BASH_CAR_COLOURS[0] }];
    for (let i = 0; i < this.bots; i++) players.push({ playerId: botId(i), colour: BASH_CAR_COLOURS[i + 1] ?? 'blue' });
    this.nextBotTick = players.map(() => 0);
    const seed = (this.opts.seed ?? 1) + this.runs * 7919;
    const s = createMatch(this.arenaValue, players, { seed, ...(this.opts.matchSeconds !== undefined ? { matchSeconds: this.opts.matchSeconds } : {}) });
    return { ...s, cars: practiceSpots(s, players.length) };
  }
}

/**
 * Start spots for solo practice. createMatch spreads extra cars along x only, which on one phone (a ~52 mm wide
 * line) makes 3-4 cars of 14 mm overlap and blow apart at GO. Practice spreads them over the phone instead:
 * a column for 2, a triangle for 3, a 2 x 2 grid for 4, every car facing the middle.
 */
export function practiceSpots(s: BashState, n: number): BashState['cars'] {
  const l = s.line;
  const cx = (l.x0 + l.x1) / 2;
  const cy = (l.y0 + l.y1) / 2;
  const dx = (l.x1 - l.x0) / 4;
  const dy = (l.y1 - l.y0) / 4;
  const spots: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[0, 1], [0, -1]],
    3: [[0, 1.2], [-1, -0.8], [1, -0.8]],
    4: [[-1, 1], [1, -1], [-1, -1], [1, 1]],
  };
  const list = spots[n] ?? spots[4]!;
  return s.cars.map((c, i) => {
    const [a, b] = list[i] ?? [0, 0];
    const x = cx + a * dx;
    const y = cy + b * dy;
    return { ...c, x, y, angle: Math.atan2(cy - y, cx - x) };
  });
}

function frameOf(s: BashState, tick: number): BashFrame {
  const cars: RenderCar[] = s.cars.map((c) => toSnapCar(c, s.tick));
  const l = s.line;
  return {
    tick,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    line: { x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, r: l.r },
    clockTicks: s.clockTicks,
    cars,
    winner: s.winner,
    ranking: [...s.ranking],
  };
}
