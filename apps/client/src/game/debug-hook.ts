import type { Court } from '@mobop/sim';
import type { GameStateSource, RenderFrame } from '../net/contract.js';

export interface MobopDebugHook {
  /** The current interpolated frame, or null before the first snapshot. */
  frame(): RenderFrame | null;
  /** The board layout (game:layout), or null before it arrived. */
  court(): Court | null;
  /** Send a flick that starts exactly at the rendered ball (world mm/s swipe velocity). */
  flickAtBall(vx: number, vy: number): void;
}

declare global {
  interface Window {
    __mobop?: MobopDebugHook;
  }
}

/**
 * Whether the online flow installs `window.__mobop`: only when the build sets VITE_DEBUG_HOOK=1
 * (e2e and screenshot builds). Practice mode always installs it. Independent of DEV / --mode.
 */
export function debugHookEnabled(flag: unknown = import.meta.env.VITE_DEBUG_HOOK): boolean {
  return flag === '1';
}

/** Installs `window.__mobop` for Playwright. Returns an uninstaller. */
export function installDebugHook(source: GameStateSource): () => void {
  const hook: MobopDebugHook = {
    frame: () => source.sample(performance.now()),
    court: () => source.court(),
    flickAtBall: (vx, vy) => {
      const f = source.sample(performance.now());
      if (f) source.flick({ touchX: f.ball.x, touchY: f.ball.y, vx, vy });
    },
  };
  window.__mobop = hook;
  return () => {
    if (window.__mobop === hook) delete window.__mobop;
  };
}
