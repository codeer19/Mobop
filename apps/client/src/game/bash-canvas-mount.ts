import type { BashFrame, BashStateSource, BashTimedEvent } from '../net/contract.js';
import { reportDrawnBash, setBashSceneHooks } from './bash-debug-hook.js';
import { mountPhaserGame, type GameHandle, type HostLike, type InnerLike, type MountDeps } from './phaser-mount.js';

export interface BashSceneCallbacks {
  source: BashStateSource;
  dpr: number;
  onEvent: (e: BashTimedEvent) => void;
  /** The frame the scene drew (readers copy what they keep). */
  onFrame: (f: BashFrame | null) => void;
}

/**
 * Mounts the Bumper Bash game. `createGame` builds the Phaser.Game with the BashScene (BashCanvas.tsx); tests
 * pass a fake. Dispose destroys the game and detaches every hook the scene registered, so nothing keeps running.
 */
export function mountBashCanvas(
  host: HostLike,
  opts: { source: BashStateSource; onEvent: (e: BashTimedEvent) => void; onFrame: (f: BashFrame | null) => void },
  createGame: (inner: InnerLike, cb: BashSceneCallbacks) => GameHandle,
  deps: MountDeps,
): () => void {
  let live = true;
  const cb = (dpr: number): BashSceneCallbacks => ({
    source: opts.source,
    dpr,
    onEvent: (e) => {
      if (live) opts.onEvent(e);
    },
    onFrame: (f) => {
      if (live) opts.onFrame(f);
    },
  });
  return mountPhaserGame(host, (inner, dpr) => createGame(inner, cb(dpr)), deps, () => {
    live = false;
    setBashSceneHooks(null);
    reportDrawnBash(null);
    opts.onFrame(null);
  });
}
