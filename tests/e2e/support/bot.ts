import {
  BALL_RADIUS_MM,
  DASH_MAX_SPEED,
  DASH_MIN_SPEED,
  GRAVITY,
  GROUND_DECEL,
  PLAYER_RADIUS_MM,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
} from '@mobop/sim';
import type { Phone } from './phone.js';

/**
 * A scripted player that runs INSIDE the page (setInterval 20 ms), so it reacts to the rendered frame without the
 * Playwright round trip. It only uses what a person has: the rendered frame, its own slime and the swipe hook
 * (the same path as a finger). It never sends positions.
 *
 * Play: while the ball is predicted to come down over this phone on this team's side, dash under it (a horizontal
 * swipe sized to stop at the right spot), then swipe up toward the net (or toward the teammate's phone) when the ball is
 * about to reach the slime; the swing hits the ball in that direction.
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
  swipeSpeed: 1100,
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
  const k = { g: GRAVITY, rs: PLAYER_RADIUS_MM, rb: BALL_RADIUS_MM, decel: GROUND_DECEL, sMin: SWIPE_MIN_SPEED, sMax: SWIPE_MAX_SPEED, dMin: DASH_MIN_SPEED, dMax: DASH_MAX_SPEED };
  await phone.page.evaluate(
    ([o0, k0]) => {
      const opts = o0 as BotOpts;
      const K = k0 as typeof k;
      const w = window as unknown as BotWin & {
        __mobop?: {
          frame(): { phase: string; paused: boolean; ball: { x: number; y: number; vx: number; vy: number } } | null;
          court(): { netX: number; rects: { playerId: string; team: 0 | 1; x: number; w: number }[] } | null;
          localPlayer(): { id: string; x: number; y: number; onGround: boolean } | null;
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
      const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
      const step = (): void => {
        const o1 = bot.opts;
        const hook = w.__mobop;
        if (!hook || !o1.active) return;
        const f = hook.frame();
        const court = hook.court();
        const me = hook.localPlayer();
        if (!f || !court || !me || f.paused || f.phase !== 'rally') {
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
        if (tEff > 0.18) {
          const dist = Math.abs(sx - me.x);
          if (dist > 6 && me.onGround) {
            const v = clamp(Math.sqrt(2 * K.decel * dist), K.dMin, K.dMax);
            const sp = K.sMin + ((v - K.dMin) / (K.dMax - K.dMin)) * (K.sMax - K.sMin);
            hook.swipe(Math.sign(sx - me.x) * sp, 0);
            lastSwipe = t0;
            bot.stats.swipes++;
            bot.stats.approachSwipes++;
          }
          return;
        }
        // contact is about to happen: swipe toward where the ball should go
        let ux: number;
        let uy: number;
        if (o1.forceDir) {
          ux = dir * o1.forceDir.x;
          uy = o1.forceDir.y;
        } else {
          const dxv = Math.max(Math.abs(bx - me.x), 8);
          const dyv = Math.min(hitY - me.y, -10);
          ux = aim * dxv;
          uy = dyv;
        }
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
    [o, k] as const,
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
