import { DASH_MAX_SPEED, PLAYER_RADIUS_MM, type Team } from '@mobop/sim';
import type { CharacterSheetAsset, SlimeAnim } from '../assets/manifest.js';

/*
 * Pure drawing math for the slime players (no Phaser): which animation a slime shows, which sheet
 * frame, how the sprite is scaled and anchored, and the subtle procedural squash and stretch.
 */

/** Horizontal speed (mm/s) below which a slime on the ground counts as standing still. */
export const IDLE_SPEED = 25;
/** How long the 'land' squash frame shows after a 'land' event (ms). */
export const LAND_MS = 120;
/** How long the 'hit' frame shows after that player's 'hit' event (ms). */
export const HIT_MS = 200;
/** Idle loop and dash cycle rates (frames per second). */
export const IDLE_FPS = 5;
export const DASH_FPS = 10;
/** Max procedural stretch along the velocity. */
export const MOTION_STRETCH = 0.1;
/** Peak squash right after landing. */
export const LAND_SQUASH = 0.16;

export interface SlimeMotion {
  vx: number;
  vy: number;
  onGround: boolean;
}

export interface SlimeTimers {
  now: number;
  /** performance.now() ms until which the land frame shows. */
  landUntil: number;
  hitUntil: number;
  /** Victory / sad pose (point pause and match end), shown while standing on the ground. */
  result: 'victory' | 'sad' | null;
}

/** Animation for a slime body. A fresh hit wins, then the result pose, then landing, air, run, idle. */
export function selectSlimeAnim(p: SlimeMotion, t: SlimeTimers): SlimeAnim {
  if (t.hitUntil > t.now) return 'hit';
  if (t.result && p.onGround) return t.result;
  if (t.landUntil > t.now && p.onGround) return 'land';
  if (!p.onGround) return p.vy < 0 ? 'jump' : 'fall';
  return Math.abs(p.vx) > IDLE_SPEED ? 'dash' : 'idle';
}

/** Sheet frame index for an animation at time `ms`. Idle ping-pongs (0 1 2 1), dash alternates. */
export function slimeFrame(sheet: Pick<CharacterSheetAsset, 'frames'>, anim: SlimeAnim, ms: number): number {
  const frames = sheet.frames[anim];
  if (frames.length <= 1) return frames[0] ?? 0;
  const fps = anim === 'idle' ? IDLE_FPS : DASH_FPS;
  const n = Math.floor((Math.max(0, ms) / 1000) * fps);
  if (anim === 'idle' && frames.length === 3) return frames[[0, 1, 2, 1][n % 4]!]!;
  return frames[n % frames.length]!;
}

export interface SlimePlacement {
  /** World mm per sheet px (uniform). */
  scale: number;
  /** Phaser origin (0..1) = the feet anchor in the cell. */
  originX: number;
  originY: number;
}

/** The rest-pose body width maps onto 2 x PLAYER_RADIUS_MM; the sprite is drawn from its feet. */
export function slimePlacement(sheet: Pick<CharacterSheetAsset, 'bodyWidth' | 'anchorX' | 'anchorY' | 'frameWidth' | 'frameHeight'>, radiusMm = PLAYER_RADIUS_MM): SlimePlacement {
  return {
    scale: (2 * radiusMm) / sheet.bodyWidth,
    originX: sheet.anchorX / sheet.frameWidth,
    originY: sheet.anchorY / sheet.frameHeight,
  };
}

/** World y of the feet for a body centred at y (the collision circle's bottom). */
export function feetY(y: number, radiusMm = PLAYER_RADIUS_MM): number {
  return y + radiusMm;
}

/**
 * Procedural squash and stretch, multiplied onto the sprite scale. Subtle stretch along the velocity
 * (taller when moving vertically, wider when dashing), area kept; a landing squash decays over LAND_MS.
 */
export function slimeSquash(p: SlimeMotion, msSinceLand: number): { sx: number; sy: number } {
  if (msSinceLand >= 0 && msSinceLand < LAND_MS * 2) {
    const k = LAND_SQUASH * Math.exp((-3 * msSinceLand) / LAND_MS) * Math.cos((msSinceLand / (LAND_MS * 2)) * Math.PI);
    return { sx: 1 + k, sy: 1 / (1 + k) };
  }
  const speed = Math.hypot(p.vx, p.vy);
  if (speed < 1) return { sx: 1, sy: 1 };
  const k = MOTION_STRETCH * Math.min(1, speed / DASH_MAX_SPEED);
  const ux = p.vx / speed;
  const uy = p.vy / speed;
  // +1 = all vertical (stretch tall), -1 = all horizontal (stretch wide)
  const s = 1 + k * (uy * uy - ux * ux);
  return { sx: 1 / s, sy: s };
}

/** Team base under the feet: shrinks and fades as the slime leaves the floor. */
export function teamBasePose(heightAboveFloorMm: number): { scale: number; alpha: number } {
  const h = Math.max(0, heightAboveFloorMm);
  return { scale: Math.max(0.55, 1 - h / 120), alpha: Math.max(0.45, 1 - h / 90) };
}

/** Victory / sad pose: the point pause shows it for both teams, and so does the match end. */
export function resultPose(phase: string, team: Team, scorer: Team | null, winner: Team | null): 'victory' | 'sad' | null {
  if (phase === 'matchEnd' && winner !== null) return winner === team ? 'victory' : 'sad';
  if (phase === 'point' && scorer !== null) return scorer === team ? 'victory' : 'sad';
  return null;
}

/** Whether a slime's sprite (about 2.6 R wide, 2.8 R tall) intersects a camera view. */
export function slimeVisible(x: number, y: number, view: { viewX: number; viewY: number; viewW: number; viewH: number }, radiusMm = PLAYER_RADIUS_MM): boolean {
  const halfW = 1.4 * radiusMm;
  return x + halfW >= view.viewX && x - halfW <= view.viewX + view.viewW && y + radiusMm >= view.viewY && y - 2 * radiusMm <= view.viewY + view.viewH;
}
