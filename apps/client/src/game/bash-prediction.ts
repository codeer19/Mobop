/**
 * Cosmetic local prediction of THIS phone's car (decision 0009 "Client"). A swipe is applied at once to a
 * predicted copy with the sim's own swipe rule (applyDrive) and the copy is advanced with carTick, so the car
 * moves the moment the finger does. When the server confirms the swipe (its 'drive' event reaches the render
 * tick) the drawn car blends to the interpolated server car over BLEND_MS. Collisions and knockouts are never
 * decided here: a bump on the local car, or any state other than 'drive', hands the car straight back to the
 * server (blend / drop). Pure: time comes in as arguments.
 */
import { DT, applyDrive, carTick, type Car } from '@mobop/bash-sim';
import type { RenderCar } from '../net/contract.js';
import { lerpAngle } from './bash-view.js';

/** Blend from the predicted to the server car over this long once the server confirmed the swipe. */
export const BLEND_MS = 120;
/** No confirmation within this long: the server dropped the swipe (cooldown); blend back. */
export const REJECT_MS = 500;
const STEP_MS = DT * 1000;
/** Never simulate more than this many ticks per frame (tab was hidden). */
const MAX_CATCH_UP = 8;

/** What the scene draws for the local car (reused object). */
export interface DrawnCar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  predicted: boolean;
}

function toCar(c: RenderCar, nextInputTick: number): Car {
  return {
    playerId: c.playerId,
    colour: c.colour,
    slot: c.slot,
    x: c.x,
    y: c.y,
    vx: c.vx,
    vy: c.vy,
    angle: c.angle,
    spin: c.spin,
    state: c.state,
    stateTicks: c.stateTicks,
    lives: c.lives,
    protectedUntil: 0,
    nextInputTick,
    lastHitBy: null,
    lastHitTick: 0,
    kos: c.kos,
    outTick: null,
  };
}

const ease = (k: number) => 1 - (1 - k) * (1 - k);

export class BashPredictor {
  private pred: Car | null = null;
  /** Local tick counter for the swipe cooldown (advanced every 1/60 s). */
  private tick = 0;
  private nextInputTick = 0;
  private pending = 0;
  private inputAt = 0;
  private blendAt: number | null = null;
  private lastMs: number | null = null;
  private accMs = 0;
  private readonly out: DrawnCar = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, predicted: false };

  get active(): boolean {
    return this.pred !== null;
  }

  /**
   * A local swipe (world mm/s). Returns whether it was predicted (the car is driving and off cooldown).
   * Starts from what is drawn now, so a second swipe during a blend never jumps.
   */
  input(vx: number, vy: number, nowMs: number, auth: RenderCar | null): boolean {
    if (!auth || auth.state !== 'drive') return false;
    let base: Car;
    if (this.pred) {
      const o = this.out;
      base = { ...this.pred, x: o.x, y: o.y, vx: o.vx, vy: o.vy, angle: o.angle, spin: o.spin };
    } else base = toCar(auth, this.nextInputTick);
    base.nextInputTick = this.nextInputTick;
    const r = applyDrive(base, vx, vy, this.tick);
    if (!r) return false;
    this.pred = r.car;
    this.nextInputTick = r.car.nextInputTick;
    this.pending++;
    this.inputAt = nowMs;
    this.blendAt = null;
    return true;
  }

  /** The server applied one of our swipes (a 'drive' event for this player was drained). */
  confirm(nowMs: number): void {
    if (!this.pred || this.pending === 0) return;
    this.pending--;
    if (this.pending === 0) this.blendAt = nowMs;
  }

  /** The server decided something about our car (a bump): hand it back now. */
  interrupt(nowMs: number): void {
    if (!this.pred) return;
    this.pending = 0;
    if (this.blendAt === null) this.blendAt = nowMs;
  }

  reset(): void {
    this.pred = null;
    this.pending = 0;
    this.blendAt = null;
  }

  /** The local car to draw now, given the interpolated server car. */
  apply(nowMs: number, auth: RenderCar): DrawnCar {
    if (this.lastMs === null) this.lastMs = nowMs;
    this.accMs += Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    let n = 0;
    while (this.accMs >= STEP_MS && n < MAX_CATCH_UP) {
      this.tick++;
      if (this.pred) this.pred = carTick(this.pred);
      this.accMs -= STEP_MS;
      n++;
    }
    if (n === MAX_CATCH_UP) this.accMs = 0;
    const o = this.out;
    o.x = auth.x;
    o.y = auth.y;
    o.vx = auth.vx;
    o.vy = auth.vy;
    o.angle = auth.angle;
    o.spin = auth.spin;
    o.predicted = false;
    const p = this.pred;
    if (!p) return o;
    if (auth.state !== 'drive') {
      // knocked out (or respawning): the server's car, at once
      this.reset();
      return o;
    }
    if (this.pending > 0 && nowMs - this.inputAt > REJECT_MS) {
      this.pending = 0;
      this.blendAt = nowMs;
    }
    const k = this.blendAt === null ? 0 : (nowMs - this.blendAt) / BLEND_MS;
    if (k >= 1) {
      this.pred = null;
      return o;
    }
    const e = ease(Math.max(0, k));
    o.x = p.x + (auth.x - p.x) * e;
    o.y = p.y + (auth.y - p.y) * e;
    o.vx = p.vx + (auth.vx - p.vx) * e;
    o.vy = p.vy + (auth.vy - p.vy) * e;
    o.angle = lerpAngle(p.angle, auth.angle, e);
    o.spin = p.spin + (auth.spin - p.spin) * e;
    o.predicted = true;
    return o;
  }
}
