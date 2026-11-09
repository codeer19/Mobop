import type { Track } from '@mobop/chase-sim';
import type { ChaseFrame, ChaseStateSource } from '../net/contract.js';
import type { ChaseAction } from './chase-gesture.js';

/** Where the chase scene last drew the ghost on this phone (world mm, x within one loop). */
export interface DrawnChaseGhost {
  ghostX: number;
  ghostY: number;
  visible: boolean;
  /** Animation playing on the ghost sprite (e.g. 'ghost-run') and its current atlas frame. */
  anim?: string;
  frame?: number;
}

export interface MobopChaseDebugHook {
  /** The frame the scene last drew (or a fresh sample when no scene is mounted); null before the first snapshot. */
  frame(): ChaseFrame | null;
  track(): Track | null;
  localSlot(): number | null;
  /** Tap / swipe down: through the scene (local prediction) when it is mounted, else straight to the source. */
  jump(): void;
  slide(): void;
  /** The ghost as last drawn by the scene on this phone, or null when no scene is mounted. */
  drawn(): DrawnChaseGhost | null;
}

declare global {
  interface Window {
    __mobopChase?: MobopChaseDebugHook;
  }
}

type ActionHandler = (a: ChaseAction) => void;

/** Module state shared by the mounted chase scene and the hook. Cleared when the scene goes away. */
let sceneAction: ActionHandler | null = null;
let sceneFrame: (() => ChaseFrame | null) | null = null;
let drawnGhost: DrawnChaseGhost | null = null;

export function setChaseSceneHooks(h: { action: ActionHandler; frame: () => ChaseFrame | null } | null): void {
  sceneAction = h?.action ?? null;
  sceneFrame = h?.frame ?? null;
  if (!h) drawnGhost = null;
}

/** Scene calls this every frame with a reused object; the hook copies on read. */
export function reportDrawnGhost(g: DrawnChaseGhost | null): void {
  drawnGhost = g;
}

export function chaseSceneMounted(): boolean {
  return sceneAction !== null;
}

type HookHost = { __mobopChase?: MobopChaseDebugHook };

/** Installs `window.__mobopChase` for Playwright. Returns an uninstaller. */
export function installChaseDebugHook(source: ChaseStateSource, host: HookHost = globalThis as unknown as HookHost): () => void {
  const hook: MobopChaseDebugHook = {
    frame: () => (sceneFrame ? sceneFrame() : source.sample(performance.now())),
    track: () => source.track(),
    localSlot: () => source.localSlot(),
    jump: () => (sceneAction ? sceneAction('jump') : source.jump()),
    slide: () => (sceneAction ? sceneAction('slide') : source.slide()),
    drawn: () => (drawnGhost && sceneAction ? { ...drawnGhost } : null),
  };
  host.__mobopChase = hook;
  return () => {
    if (host.__mobopChase === hook) delete host.__mobopChase;
  };
}
