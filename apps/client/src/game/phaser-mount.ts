/**
 * Lifecycle of one Phaser game inside a React-owned host element. No Phaser import here, so the
 * lifecycle (and its cleanup) is unit tested in Node with fakes.
 *
 * The canvas is rendered at devicePixelRatio for sharpness: Phaser's RESIZE mode sizes the canvas to an
 * inner element that is dpr times the CSS size, and the canvas is shown at 1/dpr with a CSS transform.
 */
export interface GameHandle {
  destroy(removeCanvas: boolean): void;
  scale: { refresh(): void };
}

export interface HostLike {
  style: { setProperty(name: string, value: string): void };
  appendChild(el: never): unknown;
  getBoundingClientRect(): { width: number; height: number };
}

export interface InnerLike {
  className: string;
  style: { width: string; height: string };
  remove(): void;
}

export interface ObserverLike {
  observe(el: never): void;
  disconnect(): void;
}

export interface MountDeps {
  createElement: () => InnerLike;
  createObserver: (cb: () => void) => ObserverLike;
  devicePixelRatio: number;
}

export function browserMountDeps(): MountDeps {
  return {
    createElement: () => document.createElement('div'),
    createObserver: (cb) => new ResizeObserver(cb),
    devicePixelRatio: window.devicePixelRatio || 1,
  };
}

/**
 * Mounts a game made by `create(inner, dpr)` into `host`. Returns dispose(): disconnects the resize
 * observer, destroys the game (removing its canvas), removes the inner element, then runs `onDispose`.
 * Dispose is idempotent.
 */
export function mountPhaserGame(host: HostLike, create: (inner: InnerLike, dpr: number) => GameHandle, deps: MountDeps, onDispose?: () => void): () => void {
  const dpr = Math.max(1, Math.min(3, deps.devicePixelRatio || 1));
  const inner = deps.createElement();
  inner.className = 'game-canvas__inner';
  host.style.setProperty('--inv-dpr', String(1 / dpr));
  host.appendChild(inner as never);
  const fit = () => {
    const r = host.getBoundingClientRect();
    inner.style.width = `${Math.round(r.width * dpr)}px`;
    inner.style.height = `${Math.round(r.height * dpr)}px`;
  };
  fit();
  const game = create(inner, dpr);
  const ro = deps.createObserver(() => {
    // While React replaces the screen the host can briefly measure 0 x 0. A 0-size resize makes WebGL fail to
    // build its framebuffer ("Framebuffer status: Incomplete Attachment", e2e F-3), so keep the last size.
    const r = host.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    fit();
    game.scale.refresh();
  });
  ro.observe(host as never);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    ro.disconnect();
    game.destroy(true);
    inner.remove();
    onDispose?.();
  };
}
