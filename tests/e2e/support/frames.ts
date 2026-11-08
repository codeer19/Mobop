import type { Phone } from './phone.js';

/**
 * In-page recorder of everything one phone renders about the slimes: every 6 ms the interpolated frame (all slimes) plus the
 * local slime as DRAWN by the court scene (client prediction included, debug hook drawnLocal). Epoch ms on the page clock.
 */
export interface FrameSlime {
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
}
export interface FrameRec {
  t: number;
  /** Fractional sim tick of the interpolated frame. */
  tick: number;
  phase: string;
  paused: boolean;
  /** One slime per phone, in court.rects order. */
  slimes: FrameSlime[];
  drawn: { x: number; y: number } | null;
}

type FramesWin = {
  __frames?: { rows: (number | string | number[] | null)[][]; timer: number };
  __mobop?: {
    frame(): { tick: number; phase: string; paused: boolean; players: { x: number; y: number; vx: number; vy: number; onGround: boolean }[] } | null;
    drawnLocal(): { x: number; y: number } | null;
  };
};

export async function startFrames(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as FramesWin;
    if (w.__frames) window.clearInterval(w.__frames.timer);
    const rows: (number | string | number[] | null)[][] = [];
    const timer = window.setInterval(() => {
      const f = w.__mobop?.frame();
      if (!f) return;
      const last = rows[rows.length - 1];
      const d = w.__mobop?.drawnLocal();
      // keep a row when the tick moved or the drawn (predicted) slime moved
      if (last && last[1] === f.tick && (!d || (last[5] as number[])?.[0] === d.x)) return;
      rows.push([performance.timeOrigin + performance.now(), f.tick, f.phase, f.paused ? 1 : 0, f.players.flatMap((p) => [p.x, p.y, p.vx, p.vy, p.onGround ? 1 : 0]), d ? [d.x, d.y] : null]);
    }, 6);
    w.__frames = { rows, timer };
  });
}

export async function stopFrames(phone: Phone): Promise<FrameRec[]> {
  const rows = await phone.page.evaluate(() => {
    const w = window as unknown as FramesWin;
    if (!w.__frames) return [];
    window.clearInterval(w.__frames.timer);
    const r = w.__frames.rows;
    delete w.__frames;
    return r;
  });
  return rows.map((r) => {
    const flat = r[4] as number[];
    const slimes: FrameSlime[] = [];
    for (let i = 0; i + 4 < flat.length; i += 5) slimes.push({ x: flat[i]!, y: flat[i + 1]!, vx: flat[i + 2]!, vy: flat[i + 3]!, onGround: flat[i + 4] === 1 });
    const d = r[5] as number[] | null;
    return { t: r[0] as number, tick: r[1] as number, phase: r[2] as string, paused: r[3] === 1, slimes, drawn: d ? { x: d[0]!, y: d[1]! } : null };
  });
}

/** Position of slime `idx` in a recording at a given sim tick (linear between the two samples around it), and how far apart those were. */
export function slimeAtTick(rec: readonly FrameRec[], idx: number, tick: number): { x: number; y: number; from: number; to: number } | null {
  for (let i = 1; i < rec.length; i++) {
    const p = rec[i - 1]!;
    const q = rec[i]!;
    if (tick >= p.tick && tick <= q.tick && q.tick > p.tick) {
      const a = p.slimes[idx];
      const b = q.slimes[idx];
      if (!a || !b) return null;
      const k = (tick - p.tick) / (q.tick - p.tick);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, from: p.tick, to: q.tick };
    }
  }
  return null;
}
