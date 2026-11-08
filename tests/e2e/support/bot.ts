import {
  BALL_RADIUS_MM,
  GRAVITY,
  GROUND_FRICTION,
  IMPULSE_MAX,
  IMPULSE_MIN,
  PLAYER_RADIUS_MM,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
} from '@mobop/sim';
import { baseBrainK } from './bot-constants.js';
import { botStep, brainDecide, type BotMemo } from './bot-brain.js';
import type { Phone } from './phone.js';

/**
 * A scripted player that runs INSIDE the page (setInterval 20 ms), so it reacts to the rendered frame without the
 * Playwright round trip. It only uses what a person has: the rendered frame, its own slime and the swipe hook
 * (the same path as a finger). It never sends positions.
 *
 * Two modes:
 * - default: the planner of support/bot-brain.ts. It forward-simulates its own slime and the ball under the v2.1 swipe
 *   rules (impulse, jump on a steep swipe, friction) and fires the swipe whose 0.35 s swing touches the ball and sends it
 *   over the net (or back to the teammate). Between balls it glides under the predicted landing spot.
 *   Offline tuning and numbers: support/sim-lab.ts.
 * - `forceDir` set: the older scripted behaviour (glide under the ball, then one fixed-direction swipe), used by the hit
 *   direction and power measurements (spec 12) that need a known swipe direction.
 *
 * Team frame: x = +1 means "toward the net".
 */
export interface BotOpts {
  /** false: the slime stands still on the floor. */
  active: boolean;
  /** Probability to let a ball go by (no swipe for that approach). */
  miss: number;
  /** Probability to pass backwards to the teammate's phone when this phone has a teammate on the far side. */
  awayProb: number;
  seed: number;
  /** Magnitude of the hit swipe, world mm/s (SWIPE_MIN_SPEED..SWIPE_MAX_SPEED map to power 0..1). */
  swipeSpeed: number;
  /** Seconds the rendered frame lags the server (interpolation delay + latency) that the bot compensates for. */
  lead: number;
  /** Fixed hit direction in the team frame (unit vector, y negative = up). Overrides the aim logic. */
  forceDir: { x: number; y: number } | null;
  /** Minimum time between swipes, ms. */
  cooldownMs: number;
}

export const DEFAULT_BOT: BotOpts = {
  active: true,
  miss: 0,
  awayProb: 0,
  seed: 1,
  swipeSpeed: 380, // power ~0.71 (the old default 1100 mm/s was power 0.73 under the v2.1 range)
  lead: 0.12,
  forceDir: null,
  cooldownMs: 170,
};

export interface BotStats {
  swipes: number;
  hitSwipes: number;
  approachSwipes: number;
  skipped: number;
}

type BotWin = {
  __bot?: { opts: BotOpts; stats: BotStats; stop(): void };
};

/** Starts (or replaces) the bot on a phone. */
export async function startBot(phone: Phone, opts: Partial<BotOpts> = {}): Promise<void> {
  const o: BotOpts = { ...DEFAULT_BOT, seed: phone.index * 7919, ...opts };
  const k = {
    g: GRAVITY,
    rs: PLAYER_RADIUS_MM,
    rb: BALL_RADIUS_MM,
    friction: GROUND_FRICTION,
    sMin: SWIPE_MIN_SPEED,
    sMax: SWIPE_MAX_SPEED,
    iMin: IMPULSE_MIN,
    iMax: IMPULSE_MAX,
  };
  // the planner is shipped to the page as source text (it has no imports and no module state)
  const brainSrc = `const brainDecide = ${brainDecide.toString()};\nconst botStep = ${botStep.toString()};\nreturn botStep;`;
  await phone.page.evaluate(
    ([o0, k0, bk0, src0]) => {
      const opts = o0 as BotOpts;
      const K = k0 as typeof k;
      const BK0 = bk0 as ReturnType<typeof baseBrainK>;
      const planner = new Function(src0 as string)() as typeof botStep;
      const w = window as unknown as BotWin & {
        __mobop?: {
          frame(): { phase: string; paused: boolean; ball: { x: number; y: number; vx: number; vy: number } } | null;
          court(): { netX: number; width: number; floorY: number; netHalfWidth: number; netTopY: number; rects: { playerId: string; team: 0 | 1; x: number; w: number }[] } | null;
          localPlayer(): { id: string; x: number; y: number; vx: number; vy: number; onGround: boolean } | null;
          swipe(vx: number, vy: number): void;
        };
      };
      w.__bot?.stop();
      let s = opts.seed >>> 0;
      const rnd = (): number => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const stats: BotStats = { swipes: 0, hitSwipes: 0, approachSwipes: 0, skipped: 0 };
      let lastSwipe = -1e9;
      let plan: { skip: boolean; aim: number } | null = null;
      const memo: BotMemo = { plan: null, lastSwipe: -1e9, skipped: 0 };
      const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
      const step = (): void => {
        const o1 = bot.opts;
        const hook = w.__mobop;
        if (!hook || !o1.active) return;
        const f = hook.frame();
        const court = hook.court();
        const me = hook.localPlayer();
        if (!f || !court || !me) return;
        if (!o1.forceDir) {
          // ---- planner mode ----
          const idx = court.rects.findIndex((r) => r.playerId === me.id);
          const rect = court.rects[idx];
          if (!rect) return;
          const dir = rect.team === 0 ? 1 : -1;
          const mate = court.rects[idx - dir];
          const act = planner(
            { ...BK0, floorY: court.floorY, netX: court.netX, netHalf: court.netHalfWidth, netTopY: court.netTopY, width: court.width },
            { miss: o1.miss, awayProb: o1.awayProb, swipeSpeed: o1.swipeSpeed, lead: o1.lead, cooldownMs: o1.cooldownMs },
            {
              live: !f.paused && f.phase === 'rally',
              me: { x: me.x, y: me.y, vx: me.vx, vy: me.vy, onGround: me.onGround, boosts: me.onGround ? 1 : 0 },
              ball: f.ball,
              rect: { x: rect.x, w: rect.w, team: rect.team },
              mate: mate !== undefined && mate.team === rect.team ? { x: mate.x, w: mate.w } : null,
            },
            memo,
            performance.now(),
            rnd,
          );
          bot.stats.skipped = memo.skipped;
          if (!act) return;
          hook.swipe(act.vx, act.vy);
          bot.stats.swipes++;
          if (act.hit) bot.stats.hitSwipes++;
          else bot.stats.approachSwipes++;
          return;
        }
        // ---- fixed-direction mode (spec 12) ----
        if (f.paused || f.phase !== 'rally') {
          plan = null;
          return;
        }
        const t0 = performance.now();
        if (t0 - lastSwipe < o1.cooldownMs) return;
        const idx = court.rects.findIndex((r) => r.playerId === me.id);
        const rect = court.rects[idx];
        if (!rect) return;
        const dir = rect.team === 0 ? 1 : -1;
        const b = f.ball;
        // the serve hold: the ball hangs motionless until a slime touches it or 1.5 s pass
        if (b.vx === 0 && b.vy === 0) return;
        const lo = rect.x + K.rs;
        const hi = rect.x + rect.w - K.rs;
        const hitY = me.y - (K.rs + K.rb) * 0.8;
        const dy = hitY - b.y;
        let t = 0;
        if (dy > 0) t = Math.min(2, (-b.vy + Math.sqrt(b.vy * b.vy + 2 * K.g * dy)) / K.g);
        const bx = b.x + b.vx * t;
        const mine = bx > rect.x - 14 && bx < rect.x + rect.w + 14 && dir * (bx - court.netX) < 0;
        if (!mine) {
          plan = null;
          return;
        }
        if (!plan) {
          const mate = court.rects[idx - dir];
          const away = mate !== undefined && mate.team === rect.team && rnd() < o1.awayProb;
          plan = { skip: rnd() < o1.miss, aim: away ? -dir : dir };
          if (plan.skip) bot.stats.skipped++;
        }
        if (plan.skip) return;
        const aim = plan.aim;
        const tEff = t - o1.lead;
        const sx = clamp(bx - aim * 8, lo, hi);
        // An approach swipe opens a 0.35 s swing too; only move while that swing would expire before contact, so the
        // ball is hit by the aimed swipe (v2.1 approach swipes may also brake, i.e. point away from the net).
        if (tEff > 0.18 && tEff <= 0.4) return;
        if (tEff > 0.4) {
          // v2.1: a swipe ADDS an impulse to the slime's momentum and friction settles it. Aim for the speed that glides
          // to the spot (v^2 = 2 F d) and swipe only when the needed change is at least the smallest impulse.
          const dist = Math.abs(sx - me.x);
          if (dist > 6 && me.onGround) {
            const want = Math.sign(sx - me.x) * Math.sqrt(2 * K.friction * dist);
            const dv = want - me.vx;
            if (Math.abs(dv) >= K.iMin * 0.9) {
              const power = clamp((Math.abs(dv) - K.iMin) / (K.iMax - K.iMin), 0, 1);
              const sp = K.sMin + 1 + power * (K.sMax - K.sMin);
              hook.swipe(Math.sign(dv) * sp, 0);
              lastSwipe = t0;
              bot.stats.swipes++;
              bot.stats.approachSwipes++;
            }
          }
          return;
        }
        // contact is about to happen: swipe toward where the ball should go
        const ux = dir * o1.forceDir.x;
        const uy = o1.forceDir.y;
        const len = Math.hypot(ux, uy);
        hook.swipe((ux / len) * o1.swipeSpeed, (uy / len) * o1.swipeSpeed);
        lastSwipe = t0;
        plan = null;
        bot.stats.swipes++;
        bot.stats.hitSwipes++;
      };
      const timer = window.setInterval(step, 20);
      const bot = { opts, stats, stop: () => window.clearInterval(timer) };
      w.__bot = bot;
    },
    [o, k, baseBrainK(), brainSrc] as const,
  );
}

/** Changes options of a running bot (e.g. the swipe speed between trials). */
export async function setBot(phone: Phone, patch: Partial<BotOpts>): Promise<void> {
  await phone.page.evaluate((p) => {
    const w = window as unknown as BotWin;
    if (w.__bot) Object.assign(w.__bot.opts, p);
  }, patch);
}

export async function botStats(phone: Phone): Promise<BotStats | null> {
  return phone.page.evaluate(() => (window as unknown as BotWin).__bot?.stats ?? null);
}

export async function stopBot(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as BotWin;
    w.__bot?.stop();
    delete w.__bot;
  });
}
