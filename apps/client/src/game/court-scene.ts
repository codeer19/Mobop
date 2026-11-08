import Phaser from 'phaser';
import { BALL_RADIUS_MM, PLAYER_RADIUS_MM, type Court, type CourtRect, type SimEvent, type Team } from '@mobop/sim';
import type { GameStateSource, RenderFrame, RenderPlayer, TimedEvent } from '../net/contract.js';
import { ASSETS, type AvatarId } from '../assets/manifest.js';
import { HUD_HEIGHT } from '../ui/tokens.js';
import { BallActor, preloadBall } from './ball-actor.js';
import { hitBurstScale } from './ball-view.js';
import { makeCamera, type Camera } from './camera.js';
import { artPlacement, courtArtIndex, netEdge } from './court-art.js';
import { PCOLOR, teamColors } from './colors.js';
import { reportDrawnLocal, setSceneSwipeHandler } from './debug-hook.js';
import { SwipeTracker, type GestureIntent, type PointerSample } from './gesture.js';
import { hapticLight } from './haptics.js';
import { sfx } from './sfx.js';
import { SLIME_TEX, SlimeActor, preloadSlimes, type SlimeBody } from './slime-actor.js';
import { SlimePredictor } from './slime-prediction.js';
import { offscreenMarker, resultPose, slimeVisible } from './slime-view.js';

export interface CourtSceneOptions {
  source: GameStateSource;
  /** Canvas px per CSS px. */
  dpr: number;
  /** Avatar of each player id (room order); unknown ids fall back by join order. */
  avatarOf?: (playerId: string) => AvatarId | undefined;
  /** Called when an event is shown (in sync with the rendered ball). */
  onEvent?: (e: TimedEvent) => void;
}

const R = BALL_RADIUS_MM;
/** Events are released when the rendered tick reaches them, or after this long at the latest. */
const EVENT_MAX_HOLD_MS = 400;
const FX_FPS = 22;
/** FX sizes are authored in mm for a 9 mm ball. */
const FX_SCALE = R / 9;
/** Swipe ripple (only for recognised swipes, at the swipe start): outer diameter in CSS px, ring width, fade time. */
const RIPPLE_DIAMETER_PX = 30;
const RIPPLE_RING_PX = 4;
const RIPPLE_MS = 240;
const RIPPLE_ALPHA = 0.7;
/** Own-slime edge marker: margin from the screen edge and arrow size (CSS px). */
const EDGE_MARGIN_PX = 24;
const EDGE_ARROW_PX = 14;
/** Size of the avatar face next to the edge arrow (mm, half its body width). */
const EDGE_FACE_RADIUS_MM = 3;
const FALLBACK_AVATARS: readonly AvatarId[] = ['pip', 'splash', 'jam', 'zest'];

const TEX = {
  court: (i: number) => `court-${i}`,
  netLeft: 'net-left',
  netRight: 'net-right',
  spark: (t: Team) => `spark-${t}`,
  dust: 'dust',
  sparkle: 'sparkle',
} as const;

interface QueuedEvent {
  e: TimedEvent;
  at: number;
}

/**
 * Renders this phone's slice of the shared court: the volleyball and every slime inside this camera.
 * Contains no rules: everything comes from the GameStateSource; real swipes are forwarded as flick
 * intents (taps send nothing). The local slime is predicted cosmetically (SlimePredictor) and corrected toward the server.
 */
export class CourtScene extends Phaser.Scene {
  private readonly opts: CourtSceneOptions;
  private court: Court | null = null;
  private rect: CourtRect | null = null;
  private cam: Camera | null = null;
  private frame: RenderFrame | null = null;
  private queue: QueuedEvent[] = [];
  private ball!: BallActor;
  private readonly slimes = new Map<string, SlimeActor>();
  private predictor: SlimePredictor | null = null;
  /** Scorer of the last released point (victory / sad poses during the pause); cleared on serve. */
  private lastScorer: Team | null = null;
  private readonly swipes = new SwipeTracker();
  /** Arrow + avatar at the screen edge while your own slime is on a teammate's phone. */
  private edgeMarker: Phaser.GameObjects.Container | null = null;
  private edgeArrow: Phaser.GameObjects.Graphics | null = null;

  constructor(opts: CourtSceneOptions) {
    super({ key: 'court' });
    this.opts = opts;
  }

  preload(): void {
    ASSETS.court.phones.forEach((a, i) => this.load.image(TEX.court(i), a.url));
    this.load.image(TEX.netLeft, ASSETS.court.netHalfLeftEdge.url);
    this.load.image(TEX.netRight, ASSETS.court.netHalfRightEdge.url);
    const s = ASSETS.sprites;
    this.load.spritesheet(TEX.spark(0), s.hitSparkCoral.url, { frameWidth: s.hitSparkCoral.frameWidth, frameHeight: s.hitSparkCoral.frameHeight });
    this.load.spritesheet(TEX.spark(1), s.hitSparkCyan.url, { frameWidth: s.hitSparkCyan.frameWidth, frameHeight: s.hitSparkCyan.frameHeight });
    this.load.spritesheet(TEX.dust, s.dustPuff.url, { frameWidth: s.dustPuff.frameWidth, frameHeight: s.dustPuff.frameHeight });
    this.load.image(TEX.sparkle, s.sparkle.url);
    preloadBall(this);
    preloadSlimes(this);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(PCOLOR.skyTop);
    for (const key of [TEX.spark(0), TEX.spark(1), TEX.dust]) {
      this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, {}), frameRate: FX_FPS, hideOnComplete: true });
    }
    this.ball = new BallActor(this);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onUp(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.onUp(p));

    const swipe = (vx: number, vy: number) => {
      const me = this.localBody();
      this.send({ kind: 'flick', touchX: me?.x ?? 0, touchY: me?.y ?? 0, vx, vy });
    };
    setSceneSwipeHandler(swipe);
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      setSceneSwipeHandler(null);
      reportDrawnLocal(null);
    });
  }

  override update(): void {
    const now = performance.now();
    if (!this.court) {
      const court = this.opts.source.court();
      if (court) this.build(court);
    }
    this.updateCamera();
    this.frame = this.opts.source.sample(now);
    const me = this.opts.source.localPlayerId();
    for (const e of this.opts.source.drainEvents()) {
      // the server tick that applied our input: lets the predictor line its history up with the server
      if (e.event.type === 'dash' && e.event.playerId === me) this.predictor?.ack(e.tick);
      this.queue.push({ e, at: now });
    }
    this.releaseEvents(now);
    const f = this.frame;
    const court = this.court;
    if (!f || !court) {
      this.ball?.hide();
      for (const s of this.slimes.values()) s.setVisible(false);
      return;
    }
    this.ball.update(f, court, this.cam, this.rect, this.mmPerCss(), now);
    this.drawSlimes(f, court, now);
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
    if (rect.playerId === id) this.predictor = new SlimePredictor(court, rect);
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

  // ---------------------------------------------------------------- slimes

  private avatarFor(id: string): AvatarId {
    const a = this.opts.avatarOf?.(id);
    if (a) return a;
    const i = this.court?.rects.findIndex((r) => r.playerId === id) ?? -1;
    return FALLBACK_AVATARS[Math.max(0, i) % FALLBACK_AVATARS.length]!;
  }

  private actorFor(p: RenderPlayer): SlimeActor {
    let a = this.slimes.get(p.id);
    if (!a) {
      a = new SlimeActor(this, p.id, p.team, this.avatarFor(p.id), p.id === this.opts.source.localPlayerId());
      this.slimes.set(p.id, a);
    }
    return a;
  }

  /** The local slime as interpolated by the source (touch position for hook swipes; diagnostics only). */
  private localBody(): SlimeBody | null {
    const id = this.opts.source.localPlayerId();
    return this.frame?.players.find((p) => p.id === id) ?? null;
  }

  private drawSlimes(f: RenderFrame, court: Court, now: number): void {
    const me = this.opts.source.localPlayerId();
    const css = this.mmPerCss();
    const seen = new Set<string>();
    for (const p of f.players) {
      seen.add(p.id);
      const actor = this.actorFor(p);
      let body: SlimeBody = p;
      let landAt: number | undefined;
      let landSpeed: number | undefined;
      if (p.id === me && this.predictor) {
        body = this.predictor.update(now, p, f.tick);
        landAt = this.predictor.lastLandMs();
        landSpeed = this.predictor.lastLandSpeed();
      }
      if (p.id === me) {
        reportDrawnLocal({ x: body.x, y: body.y });
        this.drawEdgeMarker(body, css);
      }
      // any slime inside this camera is drawn: teammates may visit each other's phones
      const visible = !this.cam || slimeVisible(body.x, body.y, this.cam);
      actor.setVisible(visible);
      if (!visible) continue;
      actor.update(body, court.floorY, now, resultPose(f.phase, p.team, this.lastScorer, f.winner), css, landAt, landSpeed);
    }
    for (const [id, a] of this.slimes) {
      if (!seen.has(id)) {
        a.destroy();
        this.slimes.delete(id);
      }
    }
  }

  /**
   * Your slime is on a teammate's phone: a cream arrow (ink outline, the ball marker's style) at the
   * screen edge on that side, at the slime's height, with your avatar's face next to it.
   */
  private drawEdgeMarker(body: SlimeBody, css: number): void {
    const cam = this.cam;
    const rect = this.rect;
    if (!cam || !rect) return;
    const top = cam.viewY + (HUD_HEIGHT + 30) * css;
    const m = offscreenMarker(body.x, body.y, cam, top, (this.court?.floorY ?? cam.viewY + cam.viewH) - 10 * css);
    if (!m) {
      this.edgeMarker?.setVisible(false);
      return;
    }
    if (!this.edgeMarker || !this.edgeArrow) {
      const me = this.opts.source.localPlayerId();
      const avatar = this.avatarFor(me ?? '');
      const sheet = ASSETS.characters.sheets[avatar];
      this.edgeArrow = this.add.graphics();
      const face = this.add.sprite(0, 0, SLIME_TEX.sheet(avatar), sheet.frames.idle[0] ?? 0).setOrigin(0.5, 0.6);
      face.setScale((2 * EDGE_FACE_RADIUS_MM) / sheet.bodyWidth);
      face.setName('face');
      this.edgeMarker = this.add.container(0, 0, [this.edgeArrow, face]).setDepth(8);
    }
    const a = EDGE_ARROW_PX * css;
    const x = m.side < 0 ? rect.x + EDGE_MARGIN_PX * css : rect.x + rect.w - EDGE_MARGIN_PX * css;
    this.edgeMarker.setVisible(true).setPosition(x, m.y);
    const g = this.edgeArrow;
    g.clear();
    g.lineStyle(3 * css, PCOLOR.ink, 1);
    g.fillStyle(PCOLOR.cream50, 1);
    // arrow tip points at the edge the slime is beyond; the face sits inward of it
    const tip = m.side * (a * 1.1);
    g.fillTriangle(tip, 0, tip - m.side * a, -a, tip - m.side * a, a);
    g.strokeTriangle(tip, 0, tip - m.side * a, -a, tip - m.side * a, a);
    const face = this.edgeMarker.getByName('face') as Phaser.GameObjects.Sprite | null;
    // cells face right: mirror the face so it looks toward the arrow
    face?.setPosition(-m.side * (a * 0.2 + EDGE_FACE_RADIUS_MM * 1.3), 0).setScale(Math.abs(face.scaleX) * m.side, face.scaleY);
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
    const me = this.opts.source.localPlayerId();
    switch (e.type) {
      case 'hit': {
        const angle = ball ? Math.atan2(ball.vy, ball.vx) : -Math.PI / 2;
        this.ball.onHit(e.power, angle);
        this.slimes.get(e.playerId)?.onHit(now);
        this.spark(e.x, e.y, e.team, e.power);
        sfx.hit(e.power);
        if (e.playerId === me) hapticLight();
        break;
      }
      case 'bump': {
        const p = this.frame?.players.find((q) => q.id === e.playerId);
        this.ball.squashAt(0.16, p ? Math.atan2(e.y - p.y, e.x - p.x) : -Math.PI / 2);
        sfx.bump();
        break;
      }
      case 'land':
        if (e.playerId !== me) this.slimes.get(e.playerId)?.onLand(now);
        this.puff(e.x - 0.75 * PLAYER_RADIUS_MM, court.floorY - 0.5, 0.55);
        this.puff(e.x + 0.75 * PLAYER_RADIUS_MM, court.floorY - 0.5, 0.55);
        break;
      case 'wall':
        this.ball.squashAt(0.22, 0);
        this.puff(e.x, e.y, 0.5);
        sfx.thud();
        break;
      case 'net': {
        const angle = ball ? Math.atan2(ball.y - e.y, ball.x - e.x) : 0;
        this.ball.squashAt(0.22, angle);
        this.puff(e.x, e.y, 0.5);
        sfx.thud();
        break;
      }
      case 'floor':
        this.ball.squashAt(0.4, Math.PI / 2);
        this.puff(e.x - 11 * FX_SCALE, court.floorY - 1, 0.8);
        this.puff(e.x + 13 * FX_SCALE, court.floorY - 1, 0.9);
        sfx.floor();
        break;
      case 'point':
        this.lastScorer = e.scorer;
        sfx.point(e.scorer === this.localTeam());
        if (e.scorer === this.localTeam()) this.celebrate(e.scorer);
        break;
      case 'countdown':
        sfx.blip();
        break;
      case 'serve':
        this.lastScorer = null;
        sfx.go();
        break;
      default:
        break;
    }
  }

  /** Team-coloured hit spark at the contact point; its size shows the hit power. */
  private spark(x: number, y: number, team: Team, power: number): void {
    const s = this.add.sprite(x, y, TEX.spark(team)).setDepth(6);
    // 22 mm at power 0 up to ~30 mm at full power
    const size = 22 * FX_SCALE * hitBurstScale(power);
    s.setDisplaySize(size, size).setRotation(Math.random() * 0.6 - 0.3);
    s.play(TEX.spark(team));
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

  // Only real swipes (>= 4 mm of travel, measured in mm through the camera) are inputs. A tap or a
  // resting finger sends nothing and shows nothing.

  private sample(p: Phaser.Input.Pointer): PointerSample {
    return { x: p.x, y: p.y, t: performance.now() };
  }

  private onDown(p: Phaser.Input.Pointer): void {
    sfx.unlock();
    if (!this.cam) return;
    this.swipes.down(this.sample(p));
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (!this.cam || !p.isDown) return;
    const g = this.swipes.move(this.sample(p), this.cam);
    if (g) this.send(g);
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (!this.cam) return;
    const g = this.swipes.up(this.sample(p), this.cam);
    if (g) this.send(g);
  }

  /** Subtle swipe ripple at the swipe start: a cream ring with an ink outline that grows and fades (approved palette). */
  private ripple(x: number, y: number): void {
    const css = this.mmPerCss();
    const ring = RIPPLE_RING_PX * css;
    const outline = 2 * css;
    const r = (RIPPLE_DIAMETER_PX / 2) * css - ring / 2 - outline;
    const g = this.add.graphics().setDepth(9).setPosition(x, y).setAlpha(RIPPLE_ALPHA);
    g.lineStyle(ring + 2 * outline, PCOLOR.ink, 1);
    g.strokeCircle(0, 0, r);
    g.lineStyle(ring, PCOLOR.cream50, 1);
    g.strokeCircle(0, 0, r);
    g.setScale(0.6);
    this.tweens.add({ targets: g, scale: 1.1, alpha: 0, duration: RIPPLE_MS, ease: 'Quad.easeOut', onComplete: () => g.destroy() });
  }

  /** Predict the local slime right away (cosmetic), then send the swipe. Never sends positions. */
  private send(g: GestureIntent): void {
    const f = this.frame;
    const now = performance.now();
    if (this.predictor && f && this.predictor.input({ vx: g.vx, vy: g.vy }, now, f.phase, f.paused)) {
      const me = this.opts.source.localPlayerId();
      if (me) this.slimes.get(me)?.onSwipe(now);
    }
    this.ripple(g.touchX, g.touchY);
    this.opts.source.flick({ touchX: g.touchX, touchY: g.touchY, vx: g.vx, vy: g.vy });
  }
}
