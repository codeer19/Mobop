import type { GameStateSource, RenderFrame } from '../net/contract.js';

export interface MobopDebugHook {
  /** The current interpolated frame, or null before the first snapshot. */
  frame(): RenderFrame | null;
  /** Send a flick that starts exactly at the rendered ball (world mm/s swipe velocity). */
  flickAtBall(vx: number, vy: number): void;
}

declare global {
  interface Window {
    __mobop?: MobopDebugHook;
  }
}

/** Installs `window.__mobop` for Playwright (dev and practice builds only). Returns an uninstaller. */
export function installDebugHook(source: GameStateSource): () => void {
  const hook: MobopDebugHook = {
    frame: () => source.sample(performance.now()),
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
