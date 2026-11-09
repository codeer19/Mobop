import type { ChaseFrame, ChaseStateSource, ChaseTimedEvent } from '../net/contract.js';
import { setChaseSceneHooks } from './chase-debug-hook.js';
import { mountPhaserGame, type GameHandle, type HostLike, type InnerLike, type MountDeps } from './phaser-mount.js';

export interface ChaseSceneCallbacks {
  source: ChaseStateSource;
  dpr: number;
  onEvent: (e: ChaseTimedEvent) => void;
  /** The frame the scene drew (same object every frame is fine; readers copy what they keep). */
  onFrame: (f: ChaseFrame | null) => void;
}

/**
 * Mounts the Ghost Chase game. `createGame` builds the Phaser.Game with the ChaseScene (ChaseCanvas.tsx);
 * tests pass a fake. Dispose destroys the game and detaches every hook the scene registered (debug
 * hook handlers, frame/event callbacks), so nothing keeps running or keeps the source alive.
 */
export function mountChaseCanvas(
  host: HostLike,
  opts: { source: ChaseStateSource; onEvent: (e: ChaseTimedEvent) => void; onFrame: (f: ChaseFrame | null) => void },
  createGame: (inner: InnerLike, cb: ChaseSceneCallbacks) => GameHandle,
  deps: MountDeps,
): () => void {
  let live = true;
  const cb = (dpr: number): ChaseSceneCallbacks => ({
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
    // Phaser destroys scenes on its next step; detach now so nothing reaches the old scene meanwhile.
    setChaseSceneHooks(null);
    opts.onFrame(null);
  });
}
