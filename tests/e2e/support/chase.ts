import { expect, type Browser } from '@playwright/test';
import { reachGame, sleep, type ChaseEventLike, type ChaseTrackLike, type PhoneOpts, type Phone } from './phone.js';
import { installChaseTools, type RecSample } from './chase-bot.js';

/** Constants of packages/chase-sim, restated for the assertions (the specs check the product against these numbers). */
export const CHASE = {
  GHOST_HEIGHT_MM: 11,
  RUN_HITBOX_H: 11.7 - 0.4,
  SLIDE_HITBOX_H: 6.05,
  JUMP_APEX_MM: (108 * 108) / (2 * 360),
  SLIDE_TICKS: 36,
  OVERHEAD: ['branch', 'bat', 'web', 'beam', 'garland'],
  GROUND: ['tombstone', 'crate', 'pumpkin', 'tree', 'mushroom'],
} as const;

/** The chase hook's frame as the specs read it (window.__mobopChase.frame()). */
export interface ChaseFrameLike {
  tick: number;
  phase: 'countdown' | 'run' | 'over';
  phaseTicks: number;
  paused: boolean;
  ghost: { x: number; y: number; vy: number; onGround: boolean; state: string; stateTicks: number; fastFall: boolean };
  speed: number;
  distance: number;
  obstacles: { id: number; kind: string; x: number }[];
  activeSlot: number;
  graceSlot: number | null;
  crashedInto: number | null;
  best: number;
}

type ChaseWin = {
  __mobopChase?: {
    frame(): ChaseFrameLike | null;
    track(): ChaseTrackLike | null;
    localSlot(): number | null;
    jump(): void;
    slide(): void;
    drawn(): { ghostX: number; ghostY: number; visible: boolean; anim?: string; frame?: number } | null;
  };
};

export const chaseFrame = (p: Phone): Promise<ChaseFrameLike | null> => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.frame() ?? null);
export const chaseTrack = (p: Phone): Promise<ChaseTrackLike | null> => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.track() ?? null);
export const chaseSlot = (p: Phone): Promise<number | null> => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.localSlot() ?? null);
export const chaseDrawn = (p: Phone) => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.drawn() ?? null);
export const hookJump = (p: Phone): Promise<void> => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.jump());
export const hookSlide = (p: Phone): Promise<void> => p.page.evaluate(() => (window as unknown as ChaseWin).__mobopChase?.slide());

/** Phone 1 creates a Ghost Chase room, the others join, everyone is ready, arranged, placed. DPR 1: four software-WebGL pages at 2x starve the CPU. */
export async function reachChase(browser: Browser, n: number, opts: PhoneOpts = {}): Promise<{ phones: Phone[]; code: string }> {
  const r = await reachGame(browser, n, { dpr: 1, ...opts, game: 'ghost-chase' });
  // the bot / recorder script goes into every page now, inside the 3 s countdown (the first obstacle is about 2.5 s after GO)
  await Promise.all(r.phones.map((p) => installChaseTools(p)));
  return r;
}

/** Waits until the drawn frame of the phone satisfies pred (polls the page). */
export async function waitChase(p: Phone, pred: (f: ChaseFrameLike) => boolean, timeout = 30_000, what = 'condition'): Promise<ChaseFrameLike> {
  const deadline = Date.now() + timeout;
  let last: ChaseFrameLike | null = null;
  for (;;) {
    last = await chaseFrame(p);
    if (last && pred(last)) return last;
    if (Date.now() > deadline) throw new Error(`${p.label}: waited ${timeout} ms for ${what}; last frame ${JSON.stringify(last)?.slice(0, 400)}`);
    await sleep(30);
  }
}

/** Waits until every phone draws the run (phase 'run'). */
export async function waitRun(phones: readonly Phone[], timeout = 30_000): Promise<void> {
  await Promise.all(phones.map((p) => waitChase(p, (f) => f.phase === 'run', timeout, "phase 'run'")));
}

/** Waits for the game over screen on every phone. */
export async function waitOver(phones: readonly Phone[], timeout = 60_000): Promise<void> {
  await Promise.all(phones.map((p) => p.tid('screen-chase-over').waitFor({ timeout })));
}

/** Every phone's slot (index in track.rects) -> phone. */
export async function bySlot(phones: readonly Phone[]): Promise<Phone[]> {
  const out: Phone[] = [];
  for (const p of phones) {
    const s = await chaseSlot(p);
    if (s === null) throw new Error(`${p.label}: no local slot`);
    out[s] = p;
  }
  return out;
}

/** The phone that has the ghost right now (per the first phone's drawn frame). */
export async function activePhone(phones: readonly Phone[]): Promise<Phone> {
  const ordered = await bySlot(phones);
  const f = await chaseFrame(phones[0]!);
  if (!f) throw new Error('no frame');
  return ordered[f.activeSlot]!;
}

/** Waits until `p` is the active phone and the ghost is on the ground and running, with no obstacle within `clearMm` ahead. */
export async function waitQuietActive(p: Phone, clearMm = 60, timeout = 20_000): Promise<ChaseFrameLike> {
  const slot = await chaseSlot(p);
  return waitChase(p, (f) => f.phase === 'run' && f.activeSlot === slot && f.ghost.onGround && f.ghost.state === 'run' && !f.obstacles.some((o) => o.x > f.ghost.x - 8 && o.x - f.ghost.x < clearMm), timeout, 'active phone with a quiet track');
}

/** Chase events (server events as the phone received them) of one type. */
export function ofType(p: Phone, type: string): { t: number; tick: number; ev: ChaseEventLike }[] {
  return p.chaseEvents().filter((e) => e.ev.type === type);
}

// ---------------------------------------------------------------- recorder analysis

/** Linear interpolation of a per-sample numeric field at fractional tick `t` (samples sorted by tick); null outside the range. */
export function at(samples: readonly RecSample[], t: number, f: (s: RecSample) => number): number | null {
  let lo = 0;
  let hi = samples.length - 1;
  if (hi < 1 || t < samples[0]!.tick || t > samples[hi]!.tick) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.tick <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo]!;
  const b = samples[hi]!;
  if (b.tick === a.tick) return f(a);
  const k = (t - a.tick) / (b.tick - a.tick);
  return f(a) + (f(b) - f(a)) * k;
}

/** Samples with a strictly increasing tick within one run phase 'run' (a recorded series may contain several runs or countdown samples). */
export function runSamples(samples: readonly RecSample[]): RecSample[] {
  const out: RecSample[] = [];
  for (const s of samples) {
    if (s.ph !== 'run') continue;
    const last = out[out.length - 1];
    if (last && s.tick <= last.tick) {
      // a frame older than the previous one (a corrected snapshot); the specs measure the frames as drawn, so keep order only
      if (s.tick < last.tick - 0.01) continue;
      continue;
    }
    out.push(s);
  }
  return out;
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[(s.length - 1) >> 1]!;
}

export function stats(xs: readonly number[]): { n: number; min: number; median: number; mean: number; max: number } | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return { n: xs.length, min: s[0]!, median: s[(s.length - 1) >> 1]!, mean: xs.reduce((a, b) => a + b, 0) / xs.length, max: s[s.length - 1]! };
}

export const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

export function expectNoServerCrashEvents(p: Phone): void {
  expect(ofType(p, 'crash'), `${p.label}: no crash event`).toHaveLength(0);
}
