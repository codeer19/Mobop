/**
 * In-page Ghost Chase tools for the e2e suite: a scripted player and a frame recorder.
 *
 * This file is NOT imported by the specs. support/chase-bot.ts bundles it with esbuild (together with the real
 * @mobop/chase-sim: obstacleWindow and the run timeline) into one IIFE and injects it into the page, the same way
 * bot.ts ships bot-brain.ts as source. So the bot decides with exactly the numbers the server uses: the action window
 * of each obstacle (earliest and latest run tick at which a jump / slide clears it) on the track's run timeline.
 *
 * The bot only uses what a person has: the frame the phone draws (about 100 ms behind the server), the track, and the
 * jump()/slide() hook (same path as a tap / swipe down, minus the finger). It acts only while this phone is the active one.
 * It never sends anything for a phone that does not have the ghost.
 *
 * Timeline note: the ghost's x never depends on jumps or slides (RunTimeline), so the drawn x gives the run tick exactly:
 * tick = timeline.tickAtX(x), interpolated between two ticks.
 */
import { obstacleWindow, wrapX, type ObstacleWindow, type Track } from '../../../packages/chase-sim/src/index.js';
import { timelineFor, type RunTimeline } from '../../../packages/chase-sim/src/timeline.js';
import { OBSTACLES } from '../../../packages/chase-sim/src/constants.js';

export interface ChaseBotOpts {
  /** false: the bot watches but never acts. */
  active: boolean;
  /**
   * 'perfect': acts at `aim` inside the exact clear window as soon as the drawn frame reaches it.
   * 'human': also waits `reactionMs` (+ jitter) after the obstacle first came within `horizonMm` of the ghost.
   */
  mode: 'perfect' | 'human';
  /** Where in the window to act: 0 = earliest clearing tick, 1 = latest. */
  aim: number;
  reactionMs: number;
  jitterMs: number;
  horizonMm: number;
  seed: number;
}

export const DEFAULT_CHASE_BOT: ChaseBotOpts = { active: true, mode: 'perfect', aim: 0.5, reactionMs: 0, jitterMs: 0, horizonMm: 70, seed: 1 };

export interface BotAct {
  id: number;
  kind: string;
  action: 'jump' | 'slide';
  /** Drawn run tick when the action was sent, and the window it had to land in. */
  kNow: number;
  earliest: number;
  latest: number;
  /** (kNow - earliest) / (latest - earliest); inside [0,1] means inside the clear window as drawn. */
  frac: number;
  wall: number;
}
export interface ChaseBotStats {
  jumps: number;
  slides: number;
  acts: BotAct[];
  /** Obstacles seen passing behind the ghost with the run still going. */
  passed: { id: number; kind: string; ground: boolean }[];
  /** Frames where the bot could have acted but this phone was not the active one. */
  inactiveFrames: number;
  activeFrames: number;
  noWindow: number;
}

export interface RecSample {
  w: number;
  tick: number;
  ph: string;
  pt: number;
  x: number;
  y: number;
  st: string;
  og: boolean;
  d: number;
  sp: number;
  a: number;
  gr: number | null;
  cr: number | null;
  slot: number | null;
  paused: boolean;
  obs: [number, string, number][];
  dr: { x: number; y: number; v: boolean; an: string | null } | null;
  hud: { active: boolean; next: boolean; glow: boolean; edge: boolean; digits: string | null; countdown: boolean };
}

type Hook = {
  frame(): import('../../../apps/client/src/net/contract.js').ChaseFrame | null;
  track(): Track | null;
  localSlot(): number | null;
  jump(): void;
  slide(): void;
  drawn(): { ghostX: number; ghostY: number; visible: boolean; anim?: string } | null;
};

interface BotRuntime {
  opts: ChaseBotOpts;
  stats: ChaseBotStats;
  stop(): void;
}
interface RecRuntime {
  samples: RecSample[];
  stop(): void;
}
type PhaserLike = { GAMES: { renderer: { snapshot(cb: (img: { src: string }) => void): void } }[] };
type QaWindow = Window & { __mobopChase?: Hook; __chaseBot?: BotRuntime; __chaseRec?: RecRuntime; Phaser?: PhaserLike; __chaseCapCancel?: boolean };

function fracTick(tl: RunTimeline, x: number): number {
  const k = tl.tickAtX(x);
  if (k <= 0) return 0;
  const a = tl.x(k - 1);
  const b = tl.x(k);
  return b > a ? k - 1 + (x - a) / (b - a) : k;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function startBot(partial: Partial<ChaseBotOpts> = {}): void {
  const w = window as QaWindow;
  w.__chaseBot?.stop();
  const opts: ChaseBotOpts = { ...DEFAULT_CHASE_BOT, ...partial };
  const stats: ChaseBotStats = { jumps: 0, slides: 0, acts: [], passed: [], inactiveFrames: 0, activeFrames: 0, noWindow: 0 };
  const rnd = rng(opts.seed);
  const acted = new Set<number>();
  const passed = new Set<number>();
  const noticed = new Map<number, { wall: number; tick: number; extraMs: number }>();
  const windows = new Map<number, ObstacleWindow | null>();
  let stopped = false;
  let lastTick = -1;

  const tick = (): void => {
    if (stopped) return;
    const hook = w.__mobopChase;
    const f = hook?.frame();
    const track = hook?.track();
    const slot = hook?.localSlot() ?? null;
    if (!hook || !f || !track) return;
    // a new run (rematch / next room): obstacle ids start again from 0
    if (f.phase === 'countdown' || f.tick < lastTick - 1) {
      acted.clear();
      passed.clear();
      noticed.clear();
      windows.clear();
    }
    lastTick = f.tick;
    if (slot === null || f.phase !== 'run' || f.paused) return;
    const tl = timelineFor(track);
    const g = f.ghost;
    const now = performance.now();
    const kNow = fracTick(tl, g.x);
    for (const o of f.obstacles) {
      if (o.x + 14 < g.x && !passed.has(o.id) && f.crashedInto === null) {
        passed.add(o.id);
        stats.passed.push({ id: o.id, kind: o.kind, ground: OBSTACLES[o.kind].ground });
      }
    }
    if (f.activeSlot !== slot) {
      stats.inactiveFrames++;
      return;
    }
    stats.activeFrames++;
    if (!opts.active || g.state === 'crash') return;
    // the next two obstacles that are still ahead of the ghost's back edge
    let looked = 0;
    for (const o of f.obstacles) {
      if (o.x < g.x - 8 || acted.has(o.id)) continue;
      if (++looked > 2) break;
      if (o.x - g.x > 400) break;
      if (!noticed.has(o.id) && o.x - g.x < opts.horizonMm) noticed.set(o.id, { wall: now, tick: kNow, extraMs: (rnd() * 2 - 1) * opts.jitterMs });
      if (!windows.has(o.id)) windows.set(o.id, obstacleWindow(track, o));
      const win = windows.get(o.id);
      if (!win) {
        stats.noWindow++;
        continue;
      }
      let target = win.earliest + opts.aim * (win.latest - win.earliest);
      if (opts.mode === 'human') {
        const n = noticed.get(o.id);
        if (!n) continue; // not noticed yet
        target = Math.max(target, n.tick + ((opts.reactionMs + n.extraMs) / 1000) * 60);
      }
      if (kNow < target) continue;
      // not free (still airborne / sliding / landing): wait, the window usually still has room
      if (!g.onGround || g.state !== 'run') continue;
      const ground = OBSTACLES[o.kind].ground;
      acted.add(o.id);
      if (ground) {
        hook.jump();
        stats.jumps++;
      } else {
        hook.slide();
        stats.slides++;
      }
      stats.acts.push({
        id: o.id,
        kind: o.kind,
        action: ground ? 'jump' : 'slide',
        kNow,
        earliest: win.earliest,
        latest: win.latest,
        frac: win.latest > win.earliest ? (kNow - win.earliest) / (win.latest - win.earliest) : 0.5,
        wall: Date.now(),
      });
      break; // one action per frame
    }
  };
  let raf = 0;
  const loop = (): void => {
    tick();
    if (!stopped) raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const timer = window.setInterval(tick, 8);
  w.__chaseBot = {
    opts,
    stats,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
    },
  };
}

export function setBot(patch: Partial<ChaseBotOpts>): void {
  const b = (window as QaWindow).__chaseBot;
  if (b) Object.assign(b.opts, patch);
}

export function botStats(): ChaseBotStats | null {
  return (window as QaWindow).__chaseBot?.stats ?? null;
}

export function stopBot(): void {
  const w = window as QaWindow;
  w.__chaseBot?.stop();
  delete w.__chaseBot;
}

/** Records the drawn frame, the ghost as drawn and the HUD flags on every animation frame. */
export function startRecorder(): void {
  const w = window as QaWindow;
  w.__chaseRec?.stop();
  const samples: RecSample[] = [];
  let stopped = false;
  let raf = 0;
  const has = (id: string): boolean => document.querySelector(`[data-testid="${id}"]`) !== null;
  const loop = (): void => {
    if (stopped) return;
    const hook = w.__mobopChase;
    const f = hook?.frame();
    if (hook && f) {
      const d = hook.drawn();
      const digitsEl = document.querySelector('[data-testid="chase-distance"] .chase-pill__digits');
      samples.push({
        w: Date.now(),
        tick: f.tick,
        ph: f.phase,
        pt: f.phaseTicks,
        x: f.ghost.x,
        y: f.ghost.y,
        st: f.ghost.state,
        og: f.ghost.onGround,
        d: f.distance,
        sp: f.speed,
        a: f.activeSlot,
        gr: f.graceSlot,
        cr: f.crashedInto,
        slot: hook.localSlot(),
        paused: f.paused,
        obs: f.obstacles.filter((o) => o.x > f.ghost.x - 40 && o.x < f.ghost.x + 160).map((o) => [o.id, o.kind, o.x]),
        dr: d ? { x: d.ghostX, y: d.ghostY, v: d.visible, an: d.anim ?? null } : null,
        hud: {
          active: has('chase-active'),
          next: has('chase-next-up'),
          glow: has('chase-active-glow'),
          edge: has('chase-next-up-edge'),
          digits: digitsEl ? (digitsEl.textContent ?? '').trim() : null,
          countdown: has('chase-countdown'),
        },
      });
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  w.__chaseRec = {
    samples,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
    },
  };
}

export function stopRecorder(): RecSample[] {
  const w = window as QaWindow;
  const r = w.__chaseRec;
  if (!r) return [];
  r.stop();
  delete w.__chaseRec;
  return r.samples;
}

export function drainRecorder(): RecSample[] {
  const r = (window as QaWindow).__chaseRec;
  if (!r) return [];
  return r.samples.splice(0, r.samples.length);
}

/** Wrapped x helper for the specs (kept here so one copy of wrapX is used). */
export function wrapOn(track: Track, x: number): number {
  return wrapX(track, x);
}

export interface CaptureResult {
  dataUrl: string;
  slot: number | null;
  anim: string | null;
  riseMm: number;
  ghostX: number;
}

/**
 * Waits (every animation frame) until this phone draws the ghost jumping (rise >= 9 mm) or sliding in the middle of its screen,
 * then reads the canvas in that same animation frame. A normal page screenshot takes 300+ ms in headless software
 * rendering and the ghost has left the phone by then. The snapshot is the canvas only (no HUD).
 */
export function captureWhen(kind: 'jump' | 'slide', timeoutMs: number): Promise<CaptureResult | null> {
  const w = window as QaWindow;
  w.__chaseCapCancel = false;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const loop = (): void => {
      if (w.__chaseCapCancel || performance.now() - t0 > timeoutMs) {
        resolve(null);
        return;
      }
      const hook = w.__mobopChase;
      const d = hook?.drawn();
      const track = hook?.track();
      const slot = hook?.localSlot() ?? null;
      const canvas = document.querySelector('canvas');
      if (hook && d && track && slot !== null && canvas && d.visible) {
        const r = track.rects[slot]!;
        const rise = track.floorY - d.ghostY;
        const middle = d.ghostX > r.x + 16 && d.ghostX < r.x + r.w - 22;
        const ok = kind === 'jump' ? rise > 9 && middle : !!d.anim && /slide/i.test(d.anim) && middle;
        if (ok) {
          // read inside our own requestAnimationFrame callback, right after Phaser drew this frame (the drawing buffer is still intact)
          resolve({ dataUrl: canvas.toDataURL('image/png'), slot, anim: d.anim ?? null, riseMm: rise, ghostX: d.ghostX });
          return;
        }
      }
      requestAnimationFrame(loop);
    };
    loop();
  });
}

export function cancelCapture(): void {
  (window as QaWindow).__chaseCapCancel = true;
}
