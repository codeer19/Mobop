import type { Court } from '@mobop/sim';
import type { GameStateSource, RenderFrame, RenderPlayer } from '../net/contract.js';

export interface MobopDebugHook {
  /** The current interpolated frame, or null before the first snapshot. */
  frame(): RenderFrame | null;
  /** The board layout (game:layout), or null before it arrived. */
  court(): Court | null;
  /**
   * Swipe on this phone with the given velocity (world mm/s, +y down): dashes / jumps the local slime
   * and opens its swing. Goes through the court scene (with local prediction) when it is mounted.
   */
  swipe(vx: number, vy: number): void;
  /** This phone's slime as rendered by the source (interpolated), or null. */
  localPlayer(): RenderPlayer | null;
  /** This phone's slime as last DRAWN by the court scene (includes local prediction), world mm; null if no scene. */
  drawnLocal(): { x: number; y: number } | null;
}

declare global {
  interface Window {
    __mobop?: MobopDebugHook;
  }
}

/** A mounted court scene registers here so hook swipes take the same path as a real touch. */
type SwipeHandler = (vx: number, vy: number) => void;
let sceneSwipe: SwipeHandler | null = null;

export function setSceneSwipeHandler(h: SwipeHandler | null): void {
  sceneSwipe = h;
}

/** The mounted court scene reports where it drew the local slime each frame (test introspection only). */
let drawnLocalPos: { x: number; y: number } | null = null;
export function reportDrawnLocal(pos: { x: number; y: number } | null): void {
  drawnLocalPos = pos;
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
  const localPlayer = (): RenderPlayer | null => {
    const f = source.sample(performance.now());
    const id = source.localPlayerId();
    return f?.players.find((p) => p.id === id) ?? null;
  };
  const hook: MobopDebugHook = {
    frame: () => source.sample(performance.now()),
    court: () => source.court(),
    swipe: (vx, vy) => {
      if (sceneSwipe) {
        sceneSwipe(vx, vy);
        return;
      }
      const me = localPlayer();
      source.flick({ touchX: me?.x ?? 0, touchY: me?.y ?? 0, vx, vy });
    },
    localPlayer,
    drawnLocal: () => (drawnLocalPos ? { ...drawnLocalPos } : null),
  };
  window.__mobop = hook;
  return () => {
    if (window.__mobop === hook) delete window.__mobop;
  };
}
