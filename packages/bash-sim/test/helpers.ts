import {
  COUNTDOWN_TICKS,
  buildArena,
  createMatch,
  glideDistance,
  insetLine,
  insideLine,
  step,
  type Arena,
  type ArenaSlot,
  type BashEvent,
  type BashIntent,
  type BashState,
  type Car,
  type CarColour,
} from '../src/index.js';

export const COLOURS: CarColour[] = ['red', 'blue', 'green', 'orange'];

export function slots(widths: readonly number[], heightMm = 150): ArenaSlot[] {
  return widths.map((w, i) => ({ playerId: `p${i + 1}`, widthMm: w, heightMm }));
}

export function arenaN(n: number): Arena {
  return buildArena(slots(Array.from({ length: n }, () => 70)), { gapMm: 8 });
}

export function players(arena: Arena): { playerId: string; colour: CarColour }[] {
  return arena.rects.map((r, i) => ({ playerId: r.playerId, colour: COLOURS[i]! }));
}

/** A match past the countdown (phase 'battle', phaseTicks 0). */
export function started(n = 2, opts: { seed?: number; matchSeconds?: number; lives?: number } = {}): BashState {
  const arena = arenaN(n);
  let s = createMatch(arena, players(arena), { seed: opts.seed ?? 1, matchSeconds: opts.matchSeconds, lives: opts.lives });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  return s;
}

/** Replace car fields (by index). */
export function withCars(s: BashState, patch: (Partial<Car> | null)[]): BashState {
  return { ...s, cars: s.cars.map((c, i) => (patch[i] ? { ...c, ...patch[i] } : c)) };
}

export function runTicks(
  s: BashState,
  n: number,
  intentsAt?: (s: BashState, i: number) => BashIntent[],
): { state: BashState; events: BashEvent[] } {
  const events: BashEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = step(s, intentsAt ? intentsAt(s, i) : []);
    events.push(...r.events);
    s = r.state;
  }
  return { state: s, events };
}

export function drive(playerId: string, vx: number, vy: number): BashIntent {
  return { kind: 'drive', playerId, vx, vy };
}

export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

/** Tiny seeded PRNG for bots (independent of the sim RNG). */
export function lcg(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

export interface BotOptions {
  /** Angle noise (rad, uniform +-). */
  noise?: number;
  /** Ticks between decisions: min + random * spread. */
  thinkMin?: number;
  thinkSpread?: number;
  /** Chance to swipe back toward the centre when within dangerMm of the rim. */
  care?: number;
  dangerMm?: number;
}

/**
 * Noisy chase bots: every few ticks each driving car swipes toward the nearest other driving car with some
 * angle noise and a random swipe speed. With a reaction delay, a bot whose glide would end within dangerMm
 * of the rim swipes back toward the centre with probability care (imperfect self-preservation).
 */
export function makeBots(seed: number, opts: BotOptions = {}): (s: BashState) => BashIntent[] {
  const rand = lcg(seed);
  const noise = opts.noise ?? 0.5;
  const thinkMin = opts.thinkMin ?? 15;
  const thinkSpread = opts.thinkSpread ?? 25;
  const care = opts.care ?? 0.9;
  const dangerMm = opts.dangerMm ?? 20;
  const next = new Map<string, number>();
  const notice = new Map<string, number>();
  return (s) => {
    if (s.phase !== 'battle' && s.phase !== 'overtime') return [];
    const out: BashIntent[] = [];
    const cx = (s.line.x0 + s.line.x1) / 2;
    const cy = (s.line.y0 + s.line.y1) / 2;
    const danger = insetLine(s.line, dangerMm);
    for (const me of s.cars) {
      if (me.state !== 'drive' || s.tick < me.nextInputTick) continue;
      // Self-preservation, checked with a human-ish reaction delay: brake if the glide ends past the rim zone.
      const seen = notice.get(me.playerId) ?? 0;
      if (s.tick >= seen) {
        notice.set(me.playerId, s.tick + 8 + Math.floor(rand() * 12));
        const sp = Math.hypot(me.vx, me.vy);
        const g = glideDistance(sp);
        const px = sp > 0 ? me.x + (me.vx / sp) * g : me.x;
        const py = sp > 0 ? me.y + (me.vy / sp) * g : me.y;
        if (!insideLine(danger, px, py) && rand() < care) {
          const a = Math.atan2(cy - me.y, cx - me.x) + (rand() * 2 - 1) * noise;
          const speed = 300 + rand() * 250;
          out.push({ kind: 'drive', playerId: me.playerId, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
          continue;
        }
      }
      const at = next.get(me.playerId) ?? s.tick + Math.floor(rand() * thinkSpread);
      if (s.tick < at) {
        next.set(me.playerId, at);
        continue;
      }
      next.set(me.playerId, s.tick + thinkMin + Math.floor(rand() * thinkSpread));
      let tx: number;
      let ty: number;
      {
        let best: Car | null = null;
        let bd = Infinity;
        for (const o of s.cars) {
          if (o === me || o.state !== 'drive') continue;
          const d = Math.hypot(o.x - me.x, o.y - me.y);
          if (d < bd) {
            bd = d;
            best = o;
          }
        }
        if (!best) continue;
        tx = best.x - me.x;
        ty = best.y - me.y;
      }
      const a = Math.atan2(ty, tx) + (rand() * 2 - 1) * noise;
      const speed = 150 + rand() * 400;
      out.push({ kind: 'drive', playerId: me.playerId, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
    }
    return out;
  };
}

/** Play a full match with bots; returns the final state, all events and the battle length in ticks. */
export function botMatch(
  n: number,
  seed: number,
  opts: BotOptions & { maxTicks?: number } = {},
): { state: BashState; events: BashEvent[]; ticks: number } {
  let s = started(n, { seed });
  const bots = makeBots(seed * 7919 + 13, opts);
  const events: BashEvent[] = [];
  const maxTicks = opts.maxTicks ?? 60 * 300;
  let ticks = 0;
  while (s.phase !== 'over' && ticks < maxTicks) {
    const r = step(s, bots(s));
    events.push(...r.events);
    s = r.state;
    ticks++;
  }
  return { state: s, events, ticks };
}
