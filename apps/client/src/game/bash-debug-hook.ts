import type { Arena } from '@mobop/bash-sim';
import type { BashFrame, BashStateSource } from '../net/contract.js';

/** One car as last drawn by the scene on this phone (world mm; angle = drawn rotation). */
export interface DrawnBashCar {
  playerId: string;
  x: number;
  y: number;
  angle: number;
  visible: boolean;
  /** Animation key playing on the sprite (e.g. 'bb-red-drive'). */
  anim?: string;
}

export interface DrawnBash {
  cars: DrawnBashCar[];
}

export interface MobopBashDebugHook {
  /** The frame the scene last drew (or a fresh sample when no scene is mounted); null before the first snapshot. */
  frame(): BashFrame | null;
  arena(): Arena | null;
  localSlot(): number | null;
  localPlayerId(): string | null;
  /** A swipe (world mm/s): through the scene (local prediction) when it is mounted, else straight to the source. */
  drive(vx: number, vy: number): void;
  /** The cars as last drawn by the scene on this phone, or null when no scene is mounted. */
  drawn(): DrawnBash | null;
}

declare global {
  interface Window {
    __mobopBash?: MobopBashDebugHook;
  }
}

type DriveHandler = (vx: number, vy: number) => void;

let sceneDrive: DriveHandler | null = null;
let sceneFrame: (() => BashFrame | null) | null = null;
let drawnCars: DrawnBash | null = null;

export function setBashSceneHooks(h: { drive: DriveHandler; frame: () => BashFrame | null } | null): void {
  sceneDrive = h?.drive ?? null;
  sceneFrame = h?.frame ?? null;
  if (!h) drawnCars = null;
}

/** The scene reports a reused object every frame; the hook copies on read. */
export function reportDrawnBash(d: DrawnBash | null): void {
  drawnCars = d;
}

export function bashSceneMounted(): boolean {
  return sceneDrive !== null;
}

type HookHost = { __mobopBash?: MobopBashDebugHook };

/** Installs `window.__mobopBash` for Playwright. Returns an uninstaller. */
export function installBashDebugHook(source: BashStateSource, host: HookHost = globalThis as unknown as HookHost): () => void {
  const hook: MobopBashDebugHook = {
    frame: () => (sceneFrame ? sceneFrame() : source.sample(performance.now())),
    arena: () => source.arena(),
    localSlot: () => source.localSlot(),
    localPlayerId: () => source.localPlayerId(),
    drive: (vx, vy) => (sceneDrive ? sceneDrive(vx, vy) : source.drive(vx, vy)),
    drawn: () => (drawnCars && sceneDrive ? { cars: drawnCars.cars.map((c) => ({ ...c })) } : null),
  };
  host.__mobopBash = hook;
  return () => {
    if (host.__mobopBash === hook) delete host.__mobopBash;
  };
}
