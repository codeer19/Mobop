import Phaser from 'phaser';
import { BALL_RADIUS_MM, type Court, type CourtRect, type SimEvent, type Team } from '@mobop/sim';
import type { GameStateSource, RenderFrame, TimedEvent } from '../net/contract.js';
import { ASSETS } from '../assets/manifest.js';
import { HUD_HEIGHT } from '../ui/tokens.js';
import { makeCamera, screenToWorld, type Camera } from './camera.js';
import { artPlacement, courtArtIndex, netEdge } from './court-art.js';
import { BALL_ART, ballPose, ballSpriteSize, moodFrame, type Squash } from './ball-pose.js';
import { PCOLOR, teamColors } from './colors.js';
import { earlyFlick, gestureToIntent, type GestureIntent, type PointerSample } from './gesture.js';
import { hapticLight } from './haptics.js';
import { canHitNow } from './play-state.js';

export interface CourtSceneOptions {
  source: GameStateSource;
  /** Canvas px per CSS px. */
  dpr: number;
  /** Called when an event is shown (in sync with the rendered ball). */
  onEvent?: (e: TimedEvent) => void;
}

const R = BALL_RADIUS_MM;
/** Events are released when the rendered tick reaches them, or after this long at the latest. */
const EVENT_MAX_HOLD_MS = 400;
/** A server 'hit' by this phone within this window after a predicted local hit plays no second spark. */
const PREDICTION_WINDOW_MS = 600;
const FX_FPS = 22;
/** FX sizes were authored for the original 8 mm Bloop; they scale with the ball. */
const FX_SCALE = R / 8;
/** The top-edge marker face keeps its approved size (radius 5 mm) whatever the ball radius. */
const MARKER_FACE_RADIUS_MM = 5;
/** Matches the sim's per-player cooldown (250 ms): no second predicted spark inside it. */
const PREDICT_COOLDOWN_MS = 250;
/** Touch ripple: outer diameter in CSS px, ring width, fade time. */
const RIPPLE_DIAMETER_PX = 40;
const RIPPLE_RING_PX = 6;
const RIPPLE_MS = 300;

const TEX = {
  court: (i: number) => `court-${i}`,
  netLeft: 'net-left',
  netRight: 'net-right',
  faces: 'faces',
  spark: (t: Team) => `spark-${t}`,
  splat: 'splat',
  dust: 'dust',
  sparkle: 'sparkle',
} as const;

interface DownState {
  p: PointerSample;
  /** World mm of the pointerdown. */
  world: { x: number; y: number };
  sent: boolean;
}

interface QueuedEvent {
  e: TimedEvent;
  at: number;
}

/**
 * Renders this phone's slice of the shared court. Contains no rules: everything comes from the
 * GameStateSource; touches are forwarded as flick / tap intents.
 */
export class CourtScene extends Phaser.Scene {
  private readonly opts: CourtSceneOptions;
  private court: Court | null = null;
  private rect: CourtRect | null = null;
  private cam: Camera | null = null;
  private frame: RenderFrame | null = null;
  private queue: QueuedEvent[] = [];
  private squash: (Squash & { startedAt: number }) | null = null;
  private lastPredictedAt = -Infinity;

  private ball!: Phaser.GameObjects.Container;
  private ballSprite!: Phaser.GameObjects.Sprite;
  private shadow!: Phaser.GameObjects.Graphics;
  private marker!: Phaser.GameObjects.Container;
  private markerFace!: Phaser.GameObjects.Sprite;

  private down: DownState | null = null;

  constructor(opts: CourtSceneOptions) {
    super({ key: 'court' });
    this.opts = opts;
  }

  preload(): void {
    ASSETS.court.phones.forEach((a, i) => this.load.image(TEX.court(i), a.url));
    this.load.image(TEX.netLeft, ASSETS.court.netHalfLeftEdge.url);
    this.load.image(TEX.netRight, ASSETS.court.netHalfRightEdge.url);
    const s = ASSETS.sprites;
    this.load.spritesheet(TEX.faces, s.ballFaces.url, { frameWidth: s.ballFaces.frameWidth, frameHeight: s.ballFaces.frameHeight });
    this.load.spritesheet(TEX.spark(0), s.hitSparkCoral.url, { frameWidth: s.hitSparkCoral.frameWidth, frameHeight: s.hitSparkCoral.frameHeight });
    this.load.spritesheet(TEX.spark(1), s.hitSparkCyan.url, { frameWidth: s.hitSparkCyan.frameWidth, frameHeight: s.hitSparkCyan.frameHeight });
    this.load.spritesheet(TEX.splat, s.splat.url, { frameWidth: s.splat.frameWidth, frameHeight: s.splat.frameHeight });
    this.load.spritesheet(TEX.dust, s.dustPuff.url, { frameWidth: s.dustPuff.frameWidth, frameHeight: s.dustPuff.frameHeight });
    this.load.image(TEX.sparkle, s.sparkle.url);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(PCOLOR.skyTop);
    for (const key of [TEX.spark(0), TEX.spark(1), TEX.splat, TEX.dust]) {
      this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, {}), frameRate: FX_FPS, hideOnComplete: true });
    }
    this.shadow = this.add.graphics().setDepth(2);
    this.ballSprite = this.add.sprite(0, 0, TEX.faces, moodFrame('happy')).setOrigin(BALL_ART.originX, BALL_ART.originY);
    const size = ballSpriteSize(R);
    this.ballSprite.setDisplaySize(size, size);
    this.ball = this.add.container(0, 0, [this.ballSprite]).setDepth(5).setVisible(false);

    this.markerFace = this.add.sprite(0, 0, TEX.faces, moodFrame('happy')).setOrigin(0.5, BALL_ART.originY);
    const arrow = this.add.graphics();
    this.marker = this.add.container(0, 0, [arrow, this.markerFace]).setDepth(8).setVisible(false);
    this.marker.setData('arrow', arrow);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onUp(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.onUp(p));
  }

  override update(): void {
    const now = performance.now();
    if (!this.court) {
      const court = this.opts.source.court();
      if (court) this.build(court);
    }
    this.updateCamera();
    this.frame = this.opts.source.sample(now);
    for (const e of this.opts.source.drainEvents()) this.queue.push({ e, at: now });
    this.releaseEvents(now);
    this.drawBall(now);
  }

  // ---------------------------------------------------------------- layout

  private build(court: Court): void {
    this.court = court;
    const id = this.opts.source.localPlayerId();
    let idx = court.rects.findIndex((r) => r.playerId === id);
    if (idx < 0) idx = 0;
    const rect = court.rects[idx];
    if (!rect) return;
    this.rect = rect;
    const place = artPlacement(rect, court.floorY);
    // Team floor band continues below the art if this screen is relatively taller than the art.
    const band = teamColors(rect.team).base;
    this.add.rectangle(rect.x, place.y + place.h - 1, rect.w, 200, band).setOrigin(0, 0).setDepth(0);
    this.add.image(place.x, place.y, TEX.court(courtArtIndex(court.rects, idx))).setOrigin(0, 0).setDisplaySize(place.w, place.h).setDepth(0);
    const edge = netEdge(court.rects, idx);
    if (edge) {
      this.add.image(place.x, place.y, edge === 'left' ? TEX.netLeft : TEX.netRight).setOrigin(0, 0).setDisplaySize(place.w, place.h).setDepth(1);
    }
    this.updateCamera();
  }

  private updateCamera(): void {
    if (!this.rect) return;
    const { width, height } = this.scale;
    const c = this.cam;
    if (c && c.viewW * c.scale === width && Math.abs(c.viewH * c.scale - height) < 0.5) return;
    this.cam = makeCamera(this.rect, width, height);
    const main = this.cameras.main;
    main.setZoom(this.cam.scale);
    main.centerOn(this.cam.viewX + this.cam.viewW / 2, this.cam.viewY + this.cam.viewH / 2);
  }

  /** World mm per CSS px. */
  private mmPerCss(): number {
    return this.cam ? this.opts.dpr / this.cam.scale : 0.18;
  }

  private localTeam(): Team {
    return this.rect?.team ?? 0;
  }

  // ---------------------------------------------------------------- ball

  private drawBall(now: number): void {
    const f = this.frame;
    const court = this.court;
    if (!f || !court) {
      this.ball.setVisible(false);
      this.marker.setVisible(false);
      this.shadow.clear();
      return;
    }
    const { x, y, vx, vy } = f.ball;
    const sq = this.squash ? { ...this.squash, age: (now - this.squash.startedAt) / 1000 } : null;
    let pose = ballPose(vx, vy, sq);
    let dy = 0;
    // Sad puddle while Bloop lies on the floor after a point (approved screen 06).
    const onFloor = y >= court.floorY - R - 0.5;
    if (f.phase === 'point' && onFloor && !(sq && sq.age < 0.2)) {
      pose = { angle: Math.PI / 2, along: 0.72, across: 1.28, tilt: 0 };
      dy = R * (1 - 0.72);
    }
    this.ball.setVisible(true).setPosition(x, y + dy).setRotation(pose.angle).setScale(pose.along, pose.across);
    this.ballSprite.setRotation(-pose.angle + pose.tilt).setFrame(moodFrame(f.mood));

    // Floor shadow: ink 18%, shrinks with height (same rule as the approved gameplay screen).
    this.shadow.clear();
    const height = Math.max(0, court.floorY - (y + R));
    const rx = Math.max(0.4 * R, 0.99 * R - height / 14);
    this.shadow.fillStyle(PCOLOR.ink, 0.18);
    this.shadow.fillEllipse(x, court.floorY + 0.7 * FX_SCALE, rx * 2, 2.5 * FX_SCALE);

    this.drawMarker(f);
  }

  /** Bloop is above this screen: show its face and an arrow at the top edge, just under the HUD. */
  private drawMarker(f: RenderFrame): void {
    const cam = this.cam;
    const rect = this.rect;
    if (!cam || !rect) return;
    const { x, y } = f.ball;
    const above = y + R < cam.viewY;
    const overMe = x >= rect.x - R && x <= rect.x + rect.w + R;
    if (!above || !overMe) {
      this.marker.setVisible(false);
      return;
    }
    const css = this.mmPerCss();
    const margin = 26 * css;
    const mx = Math.min(rect.x + rect.w - margin, Math.max(rect.x + margin, x));
    const my = cam.viewY + (HUD_HEIGHT + 36) * css;
    // Shrinks a little the further above the screen Bloop is.
    const k = Math.max(0.75, Math.min(1, 1 - (cam.viewY - y) / 200));
    this.marker.setVisible(true).setPosition(mx, my).setScale(k);
    const faceSize = ballSpriteSize(MARKER_FACE_RADIUS_MM);
    this.markerFace.setDisplaySize(faceSize, faceSize).setFrame(moodFrame(f.mood)).setPosition(0, 0);
    const arrow = this.marker.getData('arrow') as Phaser.GameObjects.Graphics;
    const a = 12 * css;
    const top = -MARKER_FACE_RADIUS_MM - 22 * css;
    arrow.clear();
    arrow.lineStyle(3 * css, PCOLOR.ink, 1);
    arrow.fillStyle(PCOLOR.cream50, 1);
    arrow.fillTriangle(-a, top + a, a, top + a, 0, top - a * 0.4);
    arrow.strokeTriangle(-a, top + a, a, top + a, 0, top - a * 0.4);
  }

  private startSquash(amount: number, angle: number): void {
    this.squash = { amount, angle, age: 0, startedAt: performance.now() };
  }

  // ---------------------------------------------------------------- events + FX

  private releaseEvents(now: number): void {
    const tick = this.frame?.tick ?? Infinity;
    while (this.queue.length > 0) {
      const q = this.queue[0]!;
      if (q.e.tick > tick + 0.5 && now - q.at < EVENT_MAX_HOLD_MS) break;
      this.queue.shift();
      this.playEvent(q.e.event, now);
      this.opts.onEvent?.(q.e);
    }
  }

  private playEvent(e: SimEvent, now: number): void {
    const court = this.court;
    if (!court) return;
    const ball = this.frame?.ball;
    switch (e.type) {
      case 'hit': {
        const angle = ball ? Math.atan2(ball.vy, ball.vx) : -Math.PI / 2;
        this.startSquash(0.3, angle);
        const mine = e.playerId === this.opts.source.localPlayerId();
        if (mine && now - this.lastPredictedAt < PREDICTION_WINDOW_MS) break;
        this.spark(e.x, e.y, e.team);
        if (mine) hapticLight();
        break;
      }
      case 'wall':
        this.startSquash(0.22, 0);
        this.puff(e.x, e.y, 0.5);
        break;
      case 'net': {
        const angle = ball ? Math.atan2(ball.y - e.y, ball.x - e.x) : 0;
        this.startSquash(0.22, angle);
        this.puff(e.x, e.y, 0.5);
        break;
      }
      case 'floor':
        this.startSquash(0.45, Math.PI / 2);
        this.splat(e.x, court.floorY);
        this.puff(e.x - 11 * FX_SCALE, court.floorY - 1, 0.8);
        this.puff(e.x + 13 * FX_SCALE, court.floorY - 1, 0.9);
        break;
      case 'point':
        if (e.scorer === this.localTeam()) this.celebrate(e.scorer);
        break;
      default:
        break;
    }
  }

  private spark(x: number, y: number, team: Team): void {
    const s = this.add.sprite(x, y, TEX.spark(team)).setDepth(6);
    s.setDisplaySize(30 * FX_SCALE, 30 * FX_SCALE).setRotation(Math.random() * 0.6 - 0.3);
    s.play(TEX.spark(team));
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
  }

  private splat(x: number, floorY: number): void {
    const size = 34 * FX_SCALE;
    const s = this.add.sprite(x, floorY + size * 0.12, TEX.splat).setOrigin(0.5, 0.62).setDepth(4);
    s.setDisplaySize(size, size);
    s.play(TEX.splat);
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
  }

  private puff(x: number, y: number, k: number): void {
    const size = 14 * k * FX_SCALE;
    const s = this.add.sprite(x, y, TEX.dust).setOrigin(0.5, 0.75).setDepth(6);
    s.setDisplaySize(size, size);
    s.play(TEX.dust);
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
  }

  /** Confetti and sparkles for the scoring side (approved confetti style: reward palette + team colour, ink outline). */
  private celebrate(team: Team): void {
    const cam = this.cam;
    const rect = this.rect;
    if (!cam || !rect) return;
    const css = this.mmPerCss();
    const tc = teamColors(team);
    const colors = [PCOLOR.sunny500, PCOLOR.sunny300, PCOLOR.cream50, tc.base, tc.light, PCOLOR.lime300];
    const top = cam.viewY + HUD_HEIGHT * css;
    for (let i = 0; i < 26; i++) {
      const x = rect.x + Math.random() * rect.w;
      const y = top - Math.random() * 20;
      const color = colors[i % colors.length]!;
      const piece =
        i % 3 === 0
          ? this.add.circle(x, y, (6 + Math.random() * 3) * css, color)
          : this.add.rectangle(x, y, 18 * css, 10 * css, color).setRotation(Math.random() * Math.PI);
      piece.setStrokeStyle(3 * css, PCOLOR.ink).setDepth(7);
      this.tweens.add({
        targets: piece,
        y: y + 60 + Math.random() * 50,
        x: x + (Math.random() - 0.5) * 20,
        rotation: piece.rotation + (Math.random() - 0.5) * 8,
        alpha: 0,
        duration: 1300 + Math.random() * 300,
        ease: 'Quad.easeIn',
        onComplete: () => piece.destroy(),
      });
    }
    for (let i = 0; i < 4; i++) {
      const s = this.add.image(rect.x + rect.w * (0.15 + 0.23 * i), top + 12 + (i % 2) * 18, TEX.sparkle).setDepth(7);
      const size = (i % 2 ? 16 : 22) * css * 2;
      s.setDisplaySize(size, size).setScale(0);
      this.tweens.add({ targets: s, scale: size / s.width, duration: 220, delay: i * 90, yoyo: true, hold: 500, ease: 'Back.easeOut', onComplete: () => s.destroy() });
    }
  }

  // ---------------------------------------------------------------- input

  private onDown(p: Phaser.Input.Pointer): void {
    if (!this.cam) return;
    const sample = { x: p.x, y: p.y, t: performance.now() };
    const world = screenToWorld(this.cam, p.x, p.y);
    this.down = { p: sample, world, sent: false };
    // Every touch gets feedback, whether or not it can hit Bloop.
    this.ripple(world.x, world.y);
  }

  /** Touch ripple: a cream ring with an ink outline that grows and fades (approved palette). */
  private ripple(x: number, y: number): void {
    const css = this.mmPerCss();
    const ring = RIPPLE_RING_PX * css;
    const outline = 3 * css;
    const r = (RIPPLE_DIAMETER_PX / 2) * css - ring / 2 - outline;
    const g = this.add.graphics().setDepth(9).setPosition(x, y);
    g.lineStyle(ring + 2 * outline, PCOLOR.ink, 1);
    g.strokeCircle(0, 0, r);
    g.lineStyle(ring, PCOLOR.cream50, 1);
    g.strokeCircle(0, 0, r);
    g.setScale(0.6);
    this.tweens.add({ targets: g, scale: 1.15, alpha: 0, duration: RIPPLE_MS, ease: 'Quad.easeOut', onComplete: () => g.destroy() });
  }

  private onMove(p: Phaser.Input.Pointer): void {
    const d = this.down;
    if (!d || d.sent || !this.cam || !p.isDown) return;
    const g = earlyFlick(d.p, { x: p.x, y: p.y, t: performance.now() }, this.cam, this.opts.dpr);
    if (g) this.send(g, d);
  }

  private onUp(p: Phaser.Input.Pointer): void {
    const d = this.down;
    this.down = null;
    if (!d || d.sent || !this.cam) return;
    this.send(gestureToIntent(d.p, { x: p.x, y: p.y, t: performance.now() }, this.cam, this.opts.dpr), d);
  }

  private send(g: GestureIntent, d: DownState): void {
    d.sent = true;
    const f = this.frame;
    const rect = this.rect;
    const t = performance.now();
    // Cosmetic prediction only, and only when Bloop is over this phone: hit FX and haptics right away.
    if (f && rect && canHitNow(f, rect) && t - this.lastPredictedAt >= PREDICT_COOLDOWN_MS) {
      this.lastPredictedAt = t;
      this.spark(f.ball.x, f.ball.y, rect.team);
      this.startSquash(0.3, g.kind === 'flick' ? Math.atan2(g.vy, g.vx) : -Math.PI / 2);
      hapticLight();
    }
    if (g.kind === 'flick') this.opts.source.flick({ touchX: d.world.x, touchY: d.world.y, vx: g.vx, vy: g.vy });
    else this.opts.source.tap({ touchX: d.world.x, touchY: d.world.y });
  }
}
