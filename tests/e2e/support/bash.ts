import { expect, type Browser } from '@playwright/test';
import {
  CAR_RADIUS_MM,
  IMPULSE_MAX,
  IMPULSE_MIN,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  glideDistance,
  insideLine,
  type RoundRect,
} from '@mobop/bash-sim';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { QA_BASH_DIR, assemble, placeAll, readyAndStart, sleep, type BashArenaLike, type BashEventLike, type Phone, type PhoneOpts } from './phone.js';

/** The car as the page's frame / the server's snapshot describes it (fields of the bash-sim Car that cross the wire). */
export interface BashCarLike {
  playerId: string;
  colour: 'red' | 'blue' | 'green' | 'orange';
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  state: 'drive' | 'falling' | 'respawning' | 'out';
  stateTicks: number;
  lives: number;
  protected: boolean;
  kos: number;
}
/** window.__mobopBash.frame() (interpolated, about 100 ms behind the server). */
export interface BashFrameLike {
  tick: number;
  phase: 'countdown' | 'battle' | 'overtime' | 'over';
  phaseTicks: number;
  paused: boolean;
  line: RoundRect;
  clockTicks: number;
  cars: BashCarLike[];
  winner: string | null;
  ranking: string[];
}
/** A bash:snap payload (authoritative, 30 Hz). */
export interface BashSnapLike extends BashFrameLike {
  serverTime: number;
}
export interface DrawnCarLike {
  playerId: string;
  x: number;
  y: number;
  angle: number;
  visible: boolean;
  anim?: string;
}

type BashWin = {
  __mobopBash?: {
    frame(): BashFrameLike | null;
    arena(): BashArenaLike | null;
    localSlot(): number | null;
    localPlayerId(): string | null;
    drive(vx: number, vy: number): void;
    drawn(): { cars: DrawnCarLike[] } | null;
  };
};

export const bashFrame = (p: Phone): Promise<BashFrameLike | null> => p.page.evaluate(() => (window as unknown as BashWin).__mobopBash?.frame() ?? null);
export const bashHookArena = (p: Phone): Promise<BashArenaLike | null> => p.page.evaluate(() => (window as unknown as BashWin).__mobopBash?.arena() ?? null);
export const bashSlot = (p: Phone): Promise<number | null> => p.page.evaluate(() => (window as unknown as BashWin).__mobopBash?.localSlot() ?? null);
export const bashLocalId = (p: Phone): Promise<string | null> => p.page.evaluate(() => (window as unknown as BashWin).__mobopBash?.localPlayerId() ?? null);
export const bashDrawn = (p: Phone): Promise<{ cars: DrawnCarLike[] } | null> => p.page.evaluate(() => (window as unknown as BashWin).__mobopBash?.drawn() ?? null);
export const hookDrive = (p: Phone, vx: number, vy: number): Promise<void> => p.page.evaluate(([x, y]) => (window as unknown as BashWin).__mobopBash?.drive(x as number, y as number), [vx, vy]);
export const canvasCount = (p: Phone): Promise<number> => p.page.evaluate(() => document.querySelectorAll('canvas').length);

export const R = CAR_RADIUS_MM;
/** Pixels per mm of an e2e phone: 390 CSS px across 390 / 5.6 mm (DEFAULT_PX_PER_MM). */
export const PX_PER_MM = 5.6;
export const TICK_MS = 1000 / 60;
export const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

// ------------------------------------------------------------------ room

export interface BashRoom {
  /** In join order = seat = slot = left-to-right on the table. */
  phones: Phone[];
  code: string;
  arena: BashArenaLike;
  ids: string[];
  n: number;
}

/** Phone 1 creates a Bumper Bash room, the others join, everyone is ready, arranged, placed. DPR 1 (software WebGL). */
export async function reachBash(browser: Browser, n: number, opts: PhoneOpts = {}): Promise<BashRoom> {
  const r = await assemble(browser, n, { dpr: 1, ...opts, game: 'bumper-bash' });
  for (const p of r.phones) p.recordSnaps = true; // from the first snapshot on
  await readyAndStart(r.phones);
  await placeAll(r.phones);
  return roomOf(r.phones, r.code);
}

/** Builds the BashRoom of phones that are already on the game screen. */
export async function roomOf(phones: Phone[], code: string): Promise<BashRoom> {
  for (const p of phones) p.recordSnaps = true;
  const deadline = Date.now() + 10_000;
  while (!phones[0]!.arena && Date.now() < deadline) await sleep(30);
  const arena = phones[0]!.arena;
  if (!arena) throw new Error('no bash:layout received');
  const ids = await Promise.all(phones.map((p) => p.playerId()));
  return { phones, code, arena, ids, n: phones.length };
}

// ------------------------------------------------------------------ server truth (bash:snap / bash:events)

/** Snapshots the first phone received (deduplicated, ascending tick) since index `from` of its raw list. */
export function snaps(b: BashRoom, fromWall = 0): BashSnapLike[] {
  const out: BashSnapLike[] = [];
  for (const s of b.phones[0]!.bashSnaps) {
    if (s.t < fromWall) continue;
    const p = s.payload as BashSnapLike;
    const last = out[out.length - 1];
    if (last && p.tick <= last.tick) continue;
    out.push(p);
  }
  return out;
}

export function latest(b: BashRoom): BashSnapLike | null {
  return (b.phones[0]!.bashSnaps.at(-1)?.payload as BashSnapLike | undefined) ?? null;
}

export function carNow(b: BashRoom, i: number): BashCarLike {
  const s = latest(b);
  const c = s?.cars[i];
  if (!c) throw new Error(`no snapshot / car ${i} yet`);
  return c;
}

export const speedOf = (c: { vx: number; vy: number }): number => Math.hypot(c.vx, c.vy);

export async function waitSnap(b: BashRoom, pred: (s: BashSnapLike) => boolean, timeout = 20_000, what = 'condition'): Promise<BashSnapLike> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const s = latest(b);
    if (s && pred(s)) return s;
    if (Date.now() > deadline) throw new Error(`waited ${timeout} ms for ${what}; last snap ${JSON.stringify(s)?.slice(0, 500)}`);
    await sleep(15);
  }
}

export const waitBattle = (b: BashRoom, timeout = 20_000): Promise<BashSnapLike> => waitSnap(b, (s) => s.phase === 'battle', timeout, 'phase battle');

/** All server events of one type that the first phone received at or after `fromWall` (ms, test-process clock). */
export function evs(b: BashRoom, type?: string, fromWall = 0): { t: number; tick: number; ev: BashEventLike }[] {
  return b.phones[0]!.bashEvents().filter((e) => e.t >= fromWall && (!type || e.ev.type === type));
}

export async function waitEvent(b: BashRoom, type: string, pred: (e: BashEventLike) => boolean = () => true, fromWall = 0, timeout = 20_000): Promise<{ t: number; tick: number; ev: BashEventLike }> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const e = evs(b, type, fromWall).find((x) => pred(x.ev));
    if (e) return e;
    if (Date.now() > deadline) throw new Error(`waited ${timeout} ms for event ${type}; got ${JSON.stringify(evs(b, undefined, fromWall).map((x) => x.ev.type)).slice(0, 400)}`);
    await sleep(15);
  }
}

/** Waits until every listed car moves slower than `eps` mm/s in two consecutive snapshots. */
export async function waitRest(b: BashRoom, idx: readonly number[] = b.ids.map((_, i) => i), timeout = 10_000, eps = 0.4): Promise<void> {
  const deadline = Date.now() + timeout;
  let calm = 0;
  let lastTick = -1;
  for (;;) {
    const s = latest(b);
    if (s && s.tick !== lastTick) {
      lastTick = s.tick;
      const still = idx.every((i) => {
        const c = s.cars[i]!;
        return c.state !== 'drive' || speedOf(c) < eps;
      });
      calm = still ? calm + 1 : 0;
      if (calm >= 2) return;
    }
    if (Date.now() > deadline) throw new Error(`cars ${idx.join(',')} did not come to rest within ${timeout} ms: ${JSON.stringify(s?.cars.map((c) => [round(c.x), round(c.y), round(speedOf(c))]))}`);
    await sleep(15);
  }
}

// ------------------------------------------------------------------ swipes

/** Swipe speed (mm/s) that the sim maps to the given impulse (inverse of swipePower / driveImpulse). */
export function speedForImpulse(imp: number): number {
  const p = (Math.min(IMPULSE_MAX, Math.max(IMPULSE_MIN, imp)) - IMPULSE_MIN) / (IMPULSE_MAX - IMPULSE_MIN);
  return SWIPE_MIN_SPEED + p * (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED);
}

/** Impulse (mm/s) whose lone glide from rest is `d` mm; clamped to the swipe range. */
export function impulseForGlide(d: number): number {
  let lo = IMPULSE_MIN;
  let hi = IMPULSE_MAX;
  if (glideDistance(hi) <= d) return hi;
  if (glideDistance(lo) >= d) return lo;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (glideDistance(mid) < d) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface DriveResult {
  /** The impulse the server applied (drive event vx, vy). */
  ix: number;
  iy: number;
  tick: number;
  /** Test-process time at which the event arrived. */
  t: number;
  /** Test-process time at which the hook call was made. */
  sentAt: number;
}

/** A hook swipe on phone `i` in direction (dx, dy) with the given impulse; resolves with the server's drive event, or null when none came (cooldown, not driving). */
export async function swipeCar(b: BashRoom, i: number, dx: number, dy: number, impulse = IMPULSE_MAX, wait = 700): Promise<DriveResult | null> {
  const len = Math.hypot(dx, dy) || 1;
  const sp = speedForImpulse(impulse);
  return swipeVec(b, i, (dx / len) * sp, (dy / len) * sp, wait);
}

/** A hook swipe with an explicit swipe velocity (mm/s). */
export async function swipeVec(b: BashRoom, i: number, vx: number, vy: number, wait = 700): Promise<DriveResult | null> {
  const p = b.phones[i]!;
  const id = b.ids[i]!;
  const sentAt = Date.now();
  await hookDrive(p, vx, vy);
  const deadline = sentAt + wait;
  for (;;) {
    const e = evs(b, 'drive', sentAt - 5).find((x) => x.ev.playerId === id);
    if (e) return { ix: e.ev.vx!, iy: e.ev.vy!, tick: e.tick, t: e.t, sentAt };
    if (Date.now() > deadline) return null;
    await sleep(8);
  }
}

/** Moves car `i` to about (x, y) by lone swipes from rest (each swipe glides to a stop). Returns the final position error (mm). */
export async function moveCarTo(b: BashRoom, i: number, x: number, y: number, tol = 3): Promise<number> {
  let err = Infinity;
  for (let k = 0; k < 8; k++) {
    await waitRest(b, [i]);
    const c = carNow(b, i);
    const dx = x - c.x;
    const dy = y - c.y;
    err = Math.hypot(dx, dy);
    if (err <= tol || err < glideDistance(IMPULSE_MIN) / 2) return err;
    await swipeCar(b, i, dx, dy, impulseForGlide(err));
    await sleep(120);
  }
  await waitRest(b, [i]);
  const c = carNow(b, i);
  return Math.hypot(x - c.x, y - c.y);
}

/** Swipes car `i` toward the nearest edge of the knockout line until a ko event for it arrives (or `maxMs`). Returns the ko event or null. */
export async function driveOut(b: BashRoom, i: number, maxMs = 8000): Promise<{ t: number; tick: number; ev: BashEventLike } | null> {
  const id = b.ids[i]!;
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const done = evs(b, 'ko', t0 - 5).find((e) => e.ev.playerId === id);
    if (done) return done;
    const s = latest(b)!;
    const c = s.cars[i]!;
    if (c.state === 'drive') {
      const l = s.line;
      const d = [
        { dx: -1, dy: 0, m: c.x - l.x0 },
        { dx: 1, dy: 0, m: l.x1 - c.x },
        { dx: 0, dy: -1, m: c.y - l.y0 },
        { dx: 0, dy: 1, m: l.y1 - c.y },
      ].sort((p, q) => p.m - q.m)[0]!;
      await swipeCar(b, i, d.dx, d.dy, IMPULSE_MAX, 120);
    }
    await sleep(100);
  }
  return null;
}

/** Swipes car `i` to the right (max power) whenever it is slower than `minSpeed`, until its x passes `x` or `maxMs` elapses. */
export async function driveRightPast(b: BashRoom, i: number, x: number, maxMs = 12_000, minSpeed = 150): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const c = carNow(b, i);
    if (c.x >= x || c.state !== 'drive') return;
    if (c.vx < minSpeed) await swipeCar(b, i, 1, 0, IMPULSE_MAX, 120);
    await sleep(40);
  }
}

// ------------------------------------------------------------------ geometry helpers (what the page draws)

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The world rectangle a phone shows (makeCamera: the rect's bottom edge sits at the bottom of the canvas). */
export function viewOf(arena: BashArenaLike, slot: number, screenW = 390, screenH = 844): View {
  const r = arena.rects[slot]!;
  const scale = screenW / r.w;
  const h = screenH / scale;
  return { x: r.x, y: r.y + r.h - h, w: r.w, h };
}
/** apps/client/src/game/bash-view.ts carOverlapsView with CAR_DRAW_MARGIN_MM = 8. */
export function overlapsView(v: View, x: number, y: number, margin = 8): boolean {
  return x + margin > v.x && x - margin < v.x + v.w && y + margin > v.y && y - margin < v.y + v.h;
}
export { insideLine };

/** Screen px (CSS) of a world point on phone `slot`. */
export function toScreen(arena: BashArenaLike, slot: number, x: number, y: number, screenW = 390, screenH = 844): { x: number; y: number } {
  const v = viewOf(arena, slot, screenW, screenH);
  const scale = screenW / v.w;
  return { x: (x - v.x) * scale, y: (y - v.y) * scale };
}

export function expectOneCanvas(p: Phone): Promise<void> {
  return expect.poll(() => canvasCount(p), { message: `${p.label}: exactly one canvas`, timeout: 5000 }).toBe(1);
}

// ------------------------------------------------------------------ measurements

const MEASURE_FILE = path.join(QA_BASH_DIR, 'measurements.json');

/** Merge a measurement into docs/qa/2026-11-07-bumper-bash/measurements.json (specs run serially). */
export function recordBash(key: string, value: unknown): void {
  let all: Record<string, unknown> = {};
  if (existsSync(MEASURE_FILE)) {
    try {
      all = JSON.parse(readFileSync(MEASURE_FILE, 'utf8')) as Record<string, unknown>;
    } catch {
      all = {};
    }
  }
  all[key] = value;
  writeFileSync(MEASURE_FILE, JSON.stringify(all, null, 2));
}