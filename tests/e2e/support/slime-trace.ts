import type { Phone } from './phone.js';

/**
 * In-page recorder for the local slime. All times are epoch ms on the page clock (the same clock as support/probe.ts).
 *   drawn   : position of the Phaser sprite after every rendered frame (includes client-side prediction)
 *   server  : localPlayer() from the debug hook, i.e. the server state interpolated about 100 ms in the past
 *   pointer : touch / pointer events the page received
 * The sprite is reached through Phaser's global `Phaser.GAMES` and the scene's private `slimes` map. That is test-only
 * introspection of a build made with VITE_DEBUG_HOOK=1; if it is not available `drawn` stays empty and the spec reports it.
 */
export interface DrawnSample {
  t: number;
  x: number;
  y: number;
}
export interface ServerSample extends DrawnSample {
  vx: number;
  vy: number;
  onGround: boolean;
}
export interface PointerSample {
  t: number;
  type: string;
  x: number;
  y: number;
}
export interface SlimeTrace {
  drawn: DrawnSample[];
  server: ServerSample[];
  pointer: PointerSample[];
  /** Phaser frames rendered per second while the trace ran (0 if the scene was not reachable). */
  renderFps: number;
  phaserReachable: boolean;
}

type TraceWin = {
  __st?: { drawn: number[][]; server: number[][]; pointer: (number | string)[][]; on: boolean; frames: number; t0: number; reach: boolean; off: () => void };
};

export async function startSlimeTrace(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as TraceWin & {
      Phaser?: { GAMES?: { scene: { getScene(k: string): unknown }; events: { on(e: string, f: () => void): void; off(e: string, f: () => void): void } }[] };
      __mobop?: { localPlayer(): { id: string; x: number; y: number; vx: number; vy: number; onGround: boolean } | null };
    };
    const now = (): number => performance.timeOrigin + performance.now();
    const st = { drawn: [] as number[][], server: [] as number[][], pointer: [] as (number | string)[][], on: true, frames: 0, t0: now(), reach: false, off: () => undefined as void };
    w.__st = st;
    // drawn position of the local slime, reported by the court scene every rendered frame (debug hook drawnLocal)
    const hook = w.__mobop as unknown as { drawnLocal?: () => { x: number; y: number } | null } | undefined;
    let raf = 0;
    const onRender = (): void => {
      if (!st.on) return;
      st.frames++;
      const d = hook?.drawnLocal?.();
      if (d) {
        st.reach = true;
        st.drawn.push([now(), d.x, d.y]);
      }
      raf = window.requestAnimationFrame(onRender);
    };
    raf = window.requestAnimationFrame(onRender);
    const timer = window.setInterval(() => {
      if (!st.on) return;
      const me = w.__mobop?.localPlayer();
      if (me) st.server.push([now(), me.x, me.y, me.vx, me.vy, me.onGround ? 1 : 0]);
    }, 4);
    const ptr = (e: Event): void => {
      const pe = e as PointerEvent;
      st.pointer.push([now(), pe.type, pe.clientX, pe.clientY]);
    };
    const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
    for (const t of types) window.addEventListener(t, ptr, true);
    st.off = () => {
      st.on = false;
      window.clearInterval(timer);
      window.cancelAnimationFrame(raf);
      for (const t of types) window.removeEventListener(t, ptr, true);
    };
  });
}

export async function stopSlimeTrace(phone: Phone): Promise<SlimeTrace> {
  const r = await phone.page.evaluate(() => {
    const w = window as unknown as TraceWin;
    const st = w.__st!;
    st.off();
    return { st: { drawn: st.drawn, server: st.server, pointer: st.pointer, frames: st.frames, reach: st.reach }, secs: (performance.timeOrigin + performance.now() - st.t0) / 1000 };
  });
  return {
    drawn: r.st.drawn.map((a) => ({ t: a[0]!, x: a[1]!, y: a[2]! })),
    server: r.st.server.map((a) => ({ t: a[0]!, x: a[1]!, y: a[2]!, vx: a[3]!, vy: a[4]!, onGround: a[5] === 1 })),
    pointer: r.st.pointer.map((a) => ({ t: a[0] as number, type: a[1] as string, x: a[2] as number, y: a[3] as number })),
    renderFps: r.st.frames / r.secs,
    phaserReachable: r.st.reach,
  };
}

/** First sample at or after `from` whose distance from `base` exceeds `mm`; null if none. */
export function firstMoveAfter(samples: readonly DrawnSample[], from: number, base: { x: number; y: number }, mm: number): DrawnSample | null {
  return samples.find((s) => s.t >= from && Math.hypot(s.x - base.x, s.y - base.y) > mm) ?? null;
}
