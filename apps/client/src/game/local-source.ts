import {
  buildCourt,
  createMatch,
  step,
  TICK_HZ,
  type Ball,
  type Court,
  type Intent,
  type PlayerBody,
  type SimState,
} from '@mobop/sim';
import type { AvatarId } from '../assets/manifest.js';
import type { GameStateSource, RenderFrame, RenderPlayer, TimedEvent } from '../net/contract.js';
import { botIntent } from './local-bot.js';

export const PRACTICE_PLAYER_ID = 'practice-you';
export const PRACTICE_BOT_ID = 'practice-bot';
/** Practice avatars: you are Bloop, the bot is Splash. */
export const PRACTICE_AVATARS: Readonly<Record<string, AvatarId>> = { [PRACTICE_PLAYER_ID]: 'bloop', [PRACTICE_BOT_ID]: 'splash' };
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
 * Practice mode: runs @mobop/sim in the browser on a 2-phone court (you = coral, bot = cyan on an
 * invisible second phone). Implements the same GameStateSource the network layer provides, so the
 * court scene cannot tell the difference. sample() advances the sim in fixed 1/60 s steps from the
 * caller's clock and interpolates between the last two ticks.
 */
export class LocalGameSource implements GameStateSource {
  private readonly courtValue: Court;
  private state: SimState;
  private prev: SimState;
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
    this.prev = this.state;
  }

  /** Start a fresh match (rematch in practice). */
  restart(): void {
    this.state = this.newMatch();
    this.prev = this.state;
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
    const p = this.prev;
    // A reset (new rally, slimes back on their spots) must not be blended across.
    const jump = s.phase !== p.phase;
    const k = jump ? 1 : alpha;
    this.lastFrame = frameOf(s, Math.max(0, s.tick - 1 + alpha), {
      ball: lerpBall(p.ball, s.ball, k),
      ballAngle: lerpAngle(p.ballAngle, s.ballAngle, k),
      players: s.players.map((b) => {
        const a = p.players.find((q) => q.id === b.id) ?? b;
        return renderPlayer(lerpBody(a, b, k), s.tick);
      }),
    });
    return this.lastFrame;
  }

  /** The current authoritative sim state as a frame (no interpolation, no clock advance). */
  latest(): RenderFrame {
    const s = this.state;
    return frameOf(s, s.tick, { ball: { ...s.ball }, ballAngle: s.ballAngle, players: s.players.map((b) => renderPlayer(b, s.tick)) });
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
    this.prev = this.state;
    const r = step(this.state, intents);
    this.state = r.state;
    for (const event of r.events) this.events.push({ tick: r.state.tick, event });
  }

  private newMatch(): SimState {
    return createMatch(this.courtValue, {
      seed: this.opts.seed ?? 1,
      ...(this.opts.pointsToWin !== undefined ? { pointsToWin: this.opts.pointsToWin } : {}),
      ...(this.opts.matchSeconds !== undefined ? { matchSeconds: this.opts.matchSeconds } : {}),
    });
  }
}

export function renderPlayer(p: PlayerBody, tick: number): RenderPlayer {
  return { id: p.id, team: p.team, x: p.x, y: p.y, vx: p.vx, vy: p.vy, onGround: p.onGround, facing: p.facing, swinging: tick < p.swingUntil };
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function lerpBall(a: Ball, b: Ball, k: number): Ball {
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), vx: b.vx, vy: b.vy };
}

function lerpBody(a: PlayerBody, b: PlayerBody, k: number): PlayerBody {
  return { ...b, x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
}

/** Shortest-way angle blend (ballAngle wraps at 2 pi). */
export function lerpAngle(a: number, b: number, k: number): number {
  const t = 2 * Math.PI;
  let d = (b - a) % t;
  if (d > Math.PI) d -= t;
  else if (d < -Math.PI) d += t;
  return a + d * k;
}

function frameOf(s: SimState, tick: number, moving: Pick<RenderFrame, 'ball' | 'ballAngle' | 'players'>): RenderFrame {
  return {
    tick,
    ...moving,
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
