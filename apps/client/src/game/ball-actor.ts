import Phaser from 'phaser';
import { BALL_RADIUS_MM, type Court, type CourtRect } from '@mobop/sim';
import { ASSETS } from '../assets/manifest.js';
import type { RenderFrame } from '../net/contract.js';
import { HUD_HEIGHT } from '../ui/tokens.js';
import { SQUASH_TIME, ballPose, type Squash } from './ball-pose.js';
import { ballLook, ballScale, hitBurstScale, shadowWidth, spinFrame, trailPose } from './ball-view.js';
import type { Camera } from './camera.js';
import { PCOLOR } from './colors.js';

const R = BALL_RADIUS_MM;
const B = ASSETS.ball;

export const BALL_TEX = {
  spin: 'ball-spin',
  fast: 'ball-fast',
  trail: 'ball-trail',
  hit: 'ball-hit',
  main: 'ball-main',
} as const;

/** Hit sheet playback rate (4 frames, ~180 ms). */
const HIT_FPS = 22;
/** Radius of the ball drawn in the top-edge marker (mm). */
const MARKER_RADIUS_MM = 5;

export function preloadBall(scene: Phaser.Scene): void {
  scene.load.spritesheet(BALL_TEX.spin, B.spin.url, { frameWidth: B.spin.frameWidth, frameHeight: B.spin.frameHeight });
  scene.load.spritesheet(BALL_TEX.hit, B.hit.url, { frameWidth: B.hit.frameWidth, frameHeight: B.hit.frameHeight });
  scene.load.image(BALL_TEX.fast, B.fast.url);
  scene.load.image(BALL_TEX.trail, B.trail.url);
  scene.load.image(BALL_TEX.main, B.main.url);
}

/**
 * The volleyball: spin frames (ballAngle modulo the 120 degree pattern) plus engine rotation, a
 * motion trail, the fast sprite at high speed, a floor shadow, squash on impacts, the hit sheet at a
 * hit, and the top-edge marker while the ball is above this screen.
 */
export class BallActor {
  private readonly container: Phaser.GameObjects.Container;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly trail: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Graphics;
  private readonly hitFx: Phaser.GameObjects.Sprite;
  private readonly marker: Phaser.GameObjects.Container;
  private readonly markerArrow: Phaser.GameObjects.Graphics;
  private squash: (Omit<Squash, 'age'> & { startedAt: number }) | null = null;
  private hitPower = 0;

  constructor(scene: Phaser.Scene) {
    if (!scene.anims.exists(BALL_TEX.hit)) {
      scene.anims.create({ key: BALL_TEX.hit, frames: scene.anims.generateFrameNumbers(BALL_TEX.hit, {}), frameRate: HIT_FPS, hideOnComplete: true });
    }
    this.shadow = scene.add.graphics().setDepth(2);
    this.trail = scene.add.image(0, 0, BALL_TEX.trail).setOrigin(1, 0.5).setDepth(4).setVisible(false);
    this.sprite = scene.add.sprite(0, 0, BALL_TEX.spin, 0).setOrigin(0.5, 0.5);
    this.container = scene.add.container(0, 0, [this.sprite]).setDepth(5).setVisible(false);
    this.hitFx = scene.add.sprite(0, 0, BALL_TEX.hit, 0).setDepth(6).setVisible(false);
    this.markerArrow = scene.add.graphics();
    const face = scene.add.image(0, 0, BALL_TEX.main).setScale(ballScale(B.main.diameter, MARKER_RADIUS_MM));
    this.marker = scene.add.container(0, 0, [this.markerArrow, face]).setDepth(8).setVisible(false);
  }

  /** Impact squash along `angle` (radians). */
  squashAt(amount: number, angle: number): void {
    this.squash = { amount, angle, startedAt: performance.now() };
  }

  /** A swing hit: the hit sheet plays on the ball, bigger with power, then the spin frames return. */
  onHit(power: number, angle: number): void {
    this.hitPower = power;
    this.squashAt(0.18 + 0.2 * power, angle);
    this.hitFx.setVisible(true).setRotation(angle);
    this.hitFx.play(BALL_TEX.hit);
  }

  hide(): void {
    this.container.setVisible(false);
    this.trail.setVisible(false);
    this.marker.setVisible(false);
    this.hitFx.setVisible(false);
    this.shadow.clear();
  }

  update(f: RenderFrame, court: Court, cam: Camera | null, rect: CourtRect | null, mmPerCss: number, now: number): void {
    const { x, y, vx, vy } = f.ball;
    const speed = Math.hypot(vx, vy);
    const inPlay = f.phase === 'rally';
    const sq = this.squash ? { ...this.squash, age: (now - this.squash.startedAt) / 1000 } : null;
    const raw = ballPose(vx, vy, sq);
    // A volleyball keeps its shape in flight: only 30% of the speed stretch, full impact squash.
    const impact = sq !== null && sq.age < SQUASH_TIME;
    const st = 1 + (raw.along - 1) * 0.3;
    const pose = impact ? raw : { ...raw, along: st, across: 1 / st };
    const hitting = this.hitFx.visible && this.hitFx.anims.isPlaying;

    // Fast sprite (motion lines) above ~70% of MAX_SPEED; otherwise spin frames + engine roll.
    const look = inPlay ? ballLook(speed) : 'spin';
    if (look === 'fast') {
      this.sprite.setTexture(BALL_TEX.fast).setOrigin(260 / B.fast.width, 0.5).setScale(ballScale(B.fast.diameter));
      this.sprite.setRotation(-pose.angle + Math.atan2(vy, vx));
    } else {
      this.sprite.setTexture(BALL_TEX.spin, spinFrame(f.ballAngle)).setOrigin(0.5, 0.5).setScale(ballScale(B.spin.diameter));
      this.sprite.setRotation(-pose.angle + f.ballAngle);
    }
    this.container.setVisible(!hitting).setPosition(x, y).setRotation(pose.angle).setScale(pose.along, pose.across);

    if (hitting) {
      this.hitFx.setPosition(x, y).setScale(ballScale(B.hit.diameter) * hitBurstScale(this.hitPower));
    } else if (this.hitFx.visible) {
      this.hitFx.setVisible(false);
    }

    const t = trailPose(vx, vy);
    if (t.visible && inPlay) {
      const k = (2 * R * 0.95) / B.trail.height;
      this.trail.setVisible(true).setPosition(x, y).setRotation(t.angle).setScale(t.length / B.trail.width, k).setAlpha(t.alpha);
    } else {
      this.trail.setVisible(false);
    }

    // Floor shadow: ink 18%, shrinks with height.
    this.shadow.clear();
    const h = court.floorY - (y + R);
    this.shadow.fillStyle(PCOLOR.ink, 0.18);
    this.shadow.fillEllipse(x, court.floorY + 1, shadowWidth(h), 2.6);

    this.drawMarker(x, y, cam, rect, mmPerCss);
  }

  /** The ball is above this screen: show a small ball and an arrow at the top edge, under the HUD. */
  private drawMarker(x: number, y: number, cam: Camera | null, rect: CourtRect | null, css: number): void {
    if (!cam || !rect) return;
    const above = y + R < cam.viewY;
    const overMe = x >= rect.x - R && x <= rect.x + rect.w + R;
    if (!above || !overMe) {
      this.marker.setVisible(false);
      return;
    }
    const margin = 26 * css;
    const mx = Math.min(rect.x + rect.w - margin, Math.max(rect.x + margin, x));
    const my = cam.viewY + (HUD_HEIGHT + 36) * css;
    const k = Math.max(0.75, Math.min(1, 1 - (cam.viewY - y) / 200));
    this.marker.setVisible(true).setPosition(mx, my).setScale(k);
    const a = 12 * css;
    const top = -MARKER_RADIUS_MM - 22 * css;
    const g = this.markerArrow;
    g.clear();
    g.lineStyle(3 * css, PCOLOR.ink, 1);
    g.fillStyle(PCOLOR.cream50, 1);
    g.fillTriangle(-a, top + a, a, top + a, 0, top - a * 0.4);
    g.strokeTriangle(-a, top + a, a, top + a, 0, top - a * 0.4);
  }

  destroy(): void {
    this.container.destroy();
    this.trail.destroy();
    this.shadow.destroy();
    this.hitFx.destroy();
    this.marker.destroy();
  }
}
