import Phaser from 'phaser';
import { OBSTACLES, OVERHEAD_BOTTOM_MM, type ChaseEvent, type ObstacleKind, type Track, type TrackRect } from '@mobop/chase-sim';
import { GHOST_CHASE_META as META, ghostChaseAssets as A } from '../assets/ghost-chase/manifest.js';
import type { ChaseFrame, ChaseStateSource, ChaseTimedEvent } from '../net/contract.js';
import { COLOR } from '../ui/tokens.js';
import { makeCamera, type Camera } from './camera.js';
import { reportDrawnGhost, setChaseSceneHooks, type DrawnChaseGhost } from './chase-debug-hook.js';
import { ChaseGesture, type ChaseAction } from './chase-gesture.js';
import { ChasePredictor } from './chase-prediction.js';
import {
  CHASE_MM_PER_PX1X,
  CHASE_MM_PER_PX2X,
  GHOST_DRAW_MARGIN_MM,
  OBSTACLE_DRAW_MARGIN_MM,
  drawXOnRect,
  firstTile,
  ghostBaseAnim,
  hangTileCount,
  markersFor,
  mayAct,
  tilesToCover,
  type GhostAnim,
} from './chase-view.js';
import { hexToInt } from './colors.js';
import { hapticLight } from './haptics.js';
import { sfx } from './sfx.js';

export interface ChaseSceneOptions {
  source: ChaseStateSource;
  /** Canvas px per CSS px. */
  dpr: number;
  onEvent?: (e: ChaseTimedEvent) => void;
  onFrame?: (f: ChaseFrame | null) => void;
}

/** World mm per file px of the @2x art. */
const S = CHASE_MM_PER_PX2X;
const PX1 = CHASE_MM_PER_PX1X;
const HANG_TILE_MM = META.hangTiles.heightMm;
/** Parallax drift (mm of layer scroll per mm run). The phones are fixed cameras, so the drift only adds a sense of speed. */
const FAR_DRIFT = 0.04;
const NEAR_DRIFT = 0.1;
const FAR_W = A.far.width * S;
const NEAR_W = A.near.width * S;
const GROUND_W = A.ground.width * S;
/** Tiles are drawn this much (mm) wider than their pitch, so antialiased tile edges never show a hairline seam. */
const SEAM_OVERLAP_MM = 0.3;
const SEAM_X = (tileW: number) => (tileW + SEAM_OVERLAP_MM) / tileW;
const LAND_MS = (META.ghost.anims.land.frames / META.ghost.anims.land.fps) * 1000;
const CELEBRATE_MS = (META.ghost.anims.celebrate.frames / META.ghost.anims.celebrate.fps) * 1000;
/** A local action played its own sound; the same authoritative event shortly after stays silent. */
const OWN_SOUND_MS = 700;
const RIPPLE_MS = 260;

const DEPTH = { sky: 0, moon: 1, far: 2, near: 3, props: 4, ground: 5, markers: 6, obstacles: 7, shadow: 8, ghost: 9, fx: 10 } as const;

type AssetKey = keyof typeof A;
const tex = (k: AssetKey) => `gc-${k}`;

/** Obstacle kind -> manifest image (sim names differ from art names for three kinds). */
const KIND_ASSET: Record<ObstacleKind, AssetKey> = {
  tombstone: 'tombstone',
  crate: 'crate',
  pumpkin: 'pumpkin',
  tree: 'hauntedTree',
  mushroom: 'mushroom',
  branch: 'hangingBranch',
  bat: 'batFlap',
  web: 'spiderWeb',
  beam: 'beam',
  garland: 'lanternGarland',
};
const HANG_ASSET: Partial<Record<ObstacleKind, AssetKey>> = { branch: 'hangVine', web: 'hangThread', beam: 'hangRope', garland: 'hangRope' };
type MetaObstacle = (typeof META.obstacles)[keyof typeof META.obstacles];
const metaOf = (kind: ObstacleKind): MetaObstacle => META.obstacles[OBSTACLES[kind].art as keyof typeof META.obstacles];

const IMAGES: readonly AssetKey[] = [
  'ghostShadow', 'tombstone', 'crate', 'pumpkin', 'hauntedTree', 'mushroom', 'hangingBranch', 'spiderWeb', 'beam', 'lanternGarland',
  'hangRope', 'hangThread', 'hangVine', 'sky', 'moon', 'far', 'near', 'ground', 'propFence', 'propGrassTuft', 'propCandles',
  'markerEdgeExitRight', 'markerEdgeEnterLeft', 'markerLoopExitLastPhone', 'markerLoopEntryFirstPhone',
];
const GHOST_ANIMS = Object.keys(META.ghost.anims) as GhostAnim[];
const animKey = (a: GhostAnim) => `ghost-${a}`;

interface ObstacleView {
  kind: ObstacleKind;
  c: Phaser.GameObjects.Container;
  stamp: number;
}

/**
 * Renders this phone's rect of the Ghost Chase track. Contains no rules: everything comes from the
 * ChaseStateSource; taps and swipes down are forwarded as jump / slide intents. Only the jump / slide
 * pose is predicted locally on the phone in control (ChasePredictor).
 */
export class ChaseScene extends Phaser.Scene {
  private readonly opts: ChaseSceneOptions;
  private track: Track | null = null;
  private rect: TrackRect | null = null;
  private slot: number | null = null;
  private cam: Camera | null = null;
  private frame: ChaseFrame | null = null;
  private readonly far: Phaser.GameObjects.Image[] = [];
  private readonly near: Phaser.GameObjects.Image[] = [];
  private readonly obstacles = new Map<number, ObstacleView>();
  private readonly freeObstacles = new Map<ObstacleKind, ObstacleView[]>();
  private stamp = 0;
  private ghost!: Phaser.GameObjects.Sprite;
  private shadow!: Phaser.GameObjects.Image;
  private readonly predictor = new ChasePredictor();
  private readonly gesture = new ChaseGesture();
  private readonly drawn: DrawnChaseGhost = { ghostX: 0, ghostY: 0, visible: false };
  private landUntil = 0;
  private celebrateUntil = 0;
  private wasOnGround = true;
  private bestAtStart = 0;
  private celebrated = false;
  private crashShown = false;
  private ownSoundAt = -Infinity;
  /** Top of the view (world y) the hang lines were built for. */
  private hangTop = 0;

  constructor(opts: ChaseSceneOptions) {
    super({ key: 'chase' });
    this.opts = opts;
  }

  preload(): void {
    for (const k of IMAGES) this.load.image(tex(k), A[k].url);
    this.load.spritesheet(tex('ghostAtlas'), A.ghostAtlas.url, { frameWidth: META.ghost.cell.width * 2, frameHeight: META.ghost.cell.height * 2 });
    const flap = META.obstacles.bat.flap;
    this.load.spritesheet(tex('batFlap'), A.batFlap.url, { frameWidth: flap.frameWidth1x * 2, frameHeight: A.batFlap.height });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLOR.grape700);
    for (const a of GHOST_ANIMS) {
      const m = META.ghost.anims[a];
      this.anims.create({ key: animKey(a), frames: this.anims.generateFrameNumbers(tex('ghostAtlas'), { frames: [...m.atlasFrames] }), frameRate: m.fps, repeat: m.loop ? -1 : 0 });
    }
    this.anims.create({ key: 'bat-flap', frames: this.anims.generateFrameNumbers(tex('batFlap'), { frames: [0, 1, 2, 1] }), frameRate: META.obstacles.bat.flap.fps, repeat: -1 });

    const cell = META.ghost.cell;
    this.shadow = this.add.image(0, 0, tex('ghostShadow')).setScale(S).setDepth(DEPTH.shadow).setVisible(false);
    this.ghost = this.add.sprite(0, 0, tex('ghostAtlas'), 0).setOrigin(cell.anchorX / cell.width, cell.anchorY / cell.height).setScale(S).setDepth(DEPTH.ghost).setVisible(false);
    this.ghost.play(animKey('run'));

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onUp(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.onUp(p));

    setChaseSceneHooks({ action: (a) => this.act(a, null), frame: () => this.frame });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      setChaseSceneHooks(null);
      reportDrawnGhost(null);
    });
  }

  override update(): void {
    const now = performance.now();
    const source = this.opts.source;
    if (!this.track) {
      const t = source.track();
      if (t) this.build(t);
    }
    this.updateCamera();
    const f = source.sample(now);
    this.frame = f;
    this.opts.onFrame?.(f);
    for (const e of source.drainEvents()) {
      this.playEvent(e.event, now);
      this.opts.onEvent?.(e);
    }
    const track = this.track;
    if (!f || !track || !this.rect) {
      this.ghost.setVisible(false);
      this.shadow.setVisible(false);
      for (const v of this.obstacles.values()) this.release(v);
      this.drawn.visible = false;
      reportDrawnGhost(this.drawn);
      return;
    }
    this.drawParallax(f.distance);
    this.drawObstacles(f, track, this.rect);
    this.drawGhost(f, track, this.rect, now);
  }

  // ---------------------------------------------------------------- layout

  private build(track: Track): void {
    this.track = track;
    const source = this.opts.source;
    let slot = source.localSlot();
    if (slot === null || slot < 0 || slot >= track.rects.length) {
      const id = source.localPlayerId();
      slot = Math.max(0, track.rects.findIndex((r) => r.playerId === id));
    }
    const rect = track.rects[slot];
    if (!rect) return;
    this.slot = slot;
    this.rect = rect;
    const n = track.rects.length;
    const floorY = track.floorY;
    const bottom = rect.y + rect.h;

    // sky: static per phone, bottom-anchored; letterbox above in the sky's top colour
    this.add.rectangle(rect.x - 2, -1000, rect.w + 4, bottom + 1000, hexToInt(COLOR.grape700)).setOrigin(0, 0).setDepth(DEPTH.sky);
    const sky = this.add.image(rect.x, bottom, tex('sky')).setOrigin(0, 1).setDepth(DEPTH.sky);
    sky.setScale(rect.w / A.sky.width);
    // the moon hangs over one phone (the third, or the last of a shorter row)
    if (slot === Math.min(2, n - 1)) {
      this.add.image(rect.x + rect.w * 0.66, rect.y + rect.h * 0.3, tex('moon')).setScale(S).setDepth(DEPTH.moon);
    }
    for (let i = 0; i < tilesToCover(rect.w, FAR_W); i++) this.far.push(this.add.image(0, floorY + 8 * PX1, tex('far')).setOrigin(0, 1).setScale(S * SEAM_X(FAR_W), S).setDepth(DEPTH.far));
    for (let i = 0; i < tilesToCover(rect.w, NEAR_W); i++) this.near.push(this.add.image(0, floorY + 6 * PX1, tex('near')).setOrigin(0, 1).setScale(S * SEAM_X(NEAR_W), S).setDepth(DEPTH.near));

    // ground: world-anchored seamless tiles (edges line up across phones), dark fill below
    this.add.rectangle(rect.x - 2, floorY + 1, rect.w + 4, bottom - floorY + 60, hexToInt(COLOR.grape900)).setOrigin(0, 0).setDepth(DEPTH.ground);
    const g0 = firstTile(rect.x, GROUND_W, 0);
    for (let i = 0; i < tilesToCover(rect.w, GROUND_W); i++) this.add.image(g0.x + i * GROUND_W, floorY, tex('ground')).setOrigin(0, 0).setScale(S * SEAM_X(GROUND_W), S).setDepth(DEPTH.ground);

    // background props, sparingly (outlined in their own tone, so they never read as obstacles)
    const prop = (k: AssetKey, fx: number) => this.add.image(rect.x + rect.w * fx, floorY + 0.6, tex(k)).setOrigin(0.5, 1).setScale(S).setDepth(DEPTH.props);
    prop('propGrassTuft', 0.82);
    if (slot % 3 === 0) prop('propFence', 0.42);
    else if (slot % 3 === 1) prop('propCandles', 0.24);
    else prop('propGrassTuft', 0.18);

    // seam and loop markers
    const m = markersFor(slot, n);
    const right = m.right === 'loopExit' ? this.add.image(rect.x + rect.w, floorY, tex('markerLoopExitLastPhone')).setOrigin(1, 200 / 210) : this.add.image(rect.x + rect.w, floorY, tex('markerEdgeExitRight')).setOrigin(1, 150 / 160);
    right.setScale(S).setDepth(DEPTH.markers);
    const left = m.left === 'loopEntry' ? this.add.image(rect.x, floorY, tex('markerLoopEntryFirstPhone')).setOrigin(0, 200 / 210) : this.add.image(rect.x, floorY, tex('markerEdgeEnterLeft')).setOrigin(0, 150 / 160).setAlpha(0.5);
    left.setScale(S).setDepth(DEPTH.markers);
    this.updateCamera();
  }

  private updateCamera(): void {
    if (!this.rect) return;
    const { width, height } = this.scale;
    const c = this.cam;
    // float products: compare with a tolerance, or the camera (and the obstacle pool) is rebuilt every frame
    if (c && Math.abs(c.viewW * c.scale - width) < 0.5 && Math.abs(c.viewH * c.scale - height) < 0.5) return;
    this.cam = makeCamera(this.rect, width, height);
    const main = this.cameras.main;
    main.setZoom(this.cam.scale);
    main.centerOn(this.cam.viewX + this.cam.viewW / 2, this.cam.viewY + this.cam.viewH / 2);
    const top = Math.min(0, this.cam.viewY);
    if (top < this.hangTop || this.obstacles.size === 0) {
      // hang lines must reach the top of a taller view: rebuild the pooled obstacles
      this.hangTop = top;
      for (const v of this.obstacles.values()) v.c.destroy();
      this.obstacles.clear();
      for (const list of this.freeObstacles.values()) for (const v of list) v.c.destroy();
      this.freeObstacles.clear();
    }
  }

  private drawParallax(distance: number): void {
    const rect = this.rect!;
    const layer = (imgs: Phaser.GameObjects.Image[], w: number, drift: number) => {
      const t = firstTile(rect.x, w, distance * drift);
      for (let i = 0; i < imgs.length; i++) imgs[i]!.x = t.x + i * w;
    };
    layer(this.far, FAR_W, FAR_DRIFT);
    layer(this.near, NEAR_W, NEAR_DRIFT);
  }

  // ---------------------------------------------------------------- obstacles

  private acquire(kind: ObstacleKind): ObstacleView {
    const free = this.freeObstacles.get(kind);
    const reused = free?.pop();
    if (reused) {
      reused.c.setVisible(true);
      return reused;
    }
    const meta = metaOf(kind);
    const track = this.track!;
    const ground = OBSTACLES[kind].ground;
    const anchorY = ground ? track.floorY : track.floorY - OVERHEAD_BOTTOM_MM;
    const topRel = -meta.anchor1x[1] * PX1;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const hang = HANG_ASSET[kind];
    if (hang) {
      const n = hangTileCount(anchorY + topRel + 1, this.hangTop, HANG_TILE_MM);
      for (const hx of meta.hangLinesXmm) {
        for (let k = 0; k < n; k++) parts.push(this.add.image(hx, topRel + 1 - k * HANG_TILE_MM, tex(hang)).setOrigin(0.5, 1).setScale(S));
      }
    }
    const ox = meta.anchor1x[0] / meta.size1x[0];
    const oy = meta.anchor1x[1] / meta.size1x[1];
    if (kind === 'bat') parts.push(this.add.sprite(0, 0, tex('batFlap'), 0).setOrigin(ox, oy).setScale(S).play('bat-flap'));
    else parts.push(this.add.image(0, 0, tex(KIND_ASSET[kind])).setOrigin(ox, oy).setScale(S));
    const c = this.add.container(0, anchorY, parts).setDepth(DEPTH.obstacles);
    return { kind, c, stamp: 0 };
  }

  private release(v: ObstacleView): void {
    v.c.setVisible(false);
    for (const [id, x] of this.obstacles) {
      if (x === v) {
        this.obstacles.delete(id);
        break;
      }
    }
    let list = this.freeObstacles.get(v.kind);
    if (!list) {
      list = [];
      this.freeObstacles.set(v.kind, list);
    }
    list.push(v);
  }

  private drawObstacles(f: ChaseFrame, track: Track, rect: TrackRect): void {
    const stamp = ++this.stamp;
    for (const o of f.obstacles) {
      const x = drawXOnRect(track, rect, o.x, OBSTACLE_DRAW_MARGIN_MM);
      if (x === null) continue;
      let v = this.obstacles.get(o.id);
      if (v && v.kind !== o.kind) {
        this.release(v);
        v = undefined;
      }
      if (!v) {
        v = this.acquire(o.kind);
        this.obstacles.set(o.id, v);
      }
      v.stamp = stamp;
      v.c.x = x;
    }
    for (const [id, v] of this.obstacles) {
      if (v.stamp !== stamp) {
        this.obstacles.delete(id);
        v.c.setVisible(false);
        let list = this.freeObstacles.get(v.kind);
        if (!list) {
          list = [];
          this.freeObstacles.set(v.kind, list);
        }
        list.push(v);
      }
    }
  }

  // ---------------------------------------------------------------- ghost

  private drawGhost(f: ChaseFrame, track: Track, rect: TrackRect, now: number): void {
    const floorY = track.floorY;
    const g = this.predictor.apply(now, f.ghost, floorY);
    const x = drawXOnRect(track, rect, f.ghost.x, GHOST_DRAW_MARGIN_MM);
    const visible = x !== null;
    this.drawn.visible = visible;
    this.drawn.ghostX = x ?? 0;
    this.drawn.ghostY = g.y;
    reportDrawnGhost(this.drawn);

    // timed poses on top of the base animation
    if (f.phase === 'countdown') {
      this.bestAtStart = f.best;
      this.celebrated = false;
    } else if (f.phase === 'run' && !this.celebrated && this.bestAtStart > 0 && f.distance > this.bestAtStart) {
      this.celebrated = true;
      this.celebrateUntil = now + CELEBRATE_MS;
    }
    if (g.onGround && !this.wasOnGround && g.state !== 'crash') this.landUntil = now + LAND_MS;
    this.wasOnGround = g.onGround;

    this.ghost.setVisible(visible);
    this.shadow.setVisible(visible);
    if (!visible) return;
    this.ghost.setPosition(x, g.y);
    const h = Math.max(0, floorY - g.y);
    const k = Math.max(0.45, 1 - h / 28);
    this.shadow.setPosition(x, floorY).setScale(S * k).setAlpha(k);

    const crashed = g.state === 'crash' || f.phase === 'over';
    if (crashed) {
      if (!this.crashShown) {
        this.crashShown = true;
        this.ghost.play(animKey('hit')).chain(animKey('death'));
      }
      return;
    }
    this.crashShown = false;
    let anim = ghostBaseAnim(g);
    if (anim === 'run' && now < this.celebrateUntil) anim = 'celebrate';
    else if (anim === 'run' && now < this.landUntil) anim = 'land';
    const key = animKey(anim);
    if (this.ghost.anims.currentAnim?.key !== key) this.ghost.play(key);
    this.drawn.anim = key;
    this.drawn.frame = Number(this.ghost.frame.name);
    if (f.phase === 'countdown' || f.paused) {
      if (this.ghost.anims.isPlaying) this.ghost.anims.pause();
    } else if (this.ghost.anims.isPaused) this.ghost.anims.resume();
  }

  // ---------------------------------------------------------------- events + FX

  private ghostVisibleHere(): boolean {
    return this.drawn.visible;
  }

  private playEvent(e: ChaseEvent, now: number): void {
    switch (e.type) {
      case 'countdown':
        sfx.blip();
        break;
      case 'go':
        sfx.go();
        break;
      case 'jump':
      case 'slide':
        if (this.ghostVisibleHere() && now - this.ownSoundAt > OWN_SOUND_MS) sfx.bump();
        break;
      case 'crash':
        sfx.floor();
        if (this.ghostVisibleHere()) this.cameras.main.shake(180, 0.006);
        break;
      default:
        break;
    }
  }

  /** Cream ring at the touch: full for an action on the phone in control, faint grape for "not your turn". */
  private ripple(x: number, y: number, ok: boolean): void {
    const cam = this.cam;
    if (!cam) return;
    const css = this.opts.dpr / cam.scale;
    const g = this.add.graphics().setDepth(DEPTH.fx).setPosition(x, y).setAlpha(ok ? 0.7 : 0.45);
    const r = 13 * css;
    g.lineStyle(8 * css, hexToInt(COLOR.ink), 1);
    g.strokeCircle(0, 0, r);
    g.lineStyle(4 * css, hexToInt(ok ? COLOR.cream50 : COLOR.grape300), 1);
    g.strokeCircle(0, 0, r);
    g.setScale(0.6);
    this.tweens.add({ targets: g, scale: 1.1, alpha: 0, duration: RIPPLE_MS, ease: 'Quad.easeOut', onComplete: () => g.destroy() });
  }

  // ---------------------------------------------------------------- input

  private onDown(p: Phaser.Input.Pointer): void {
    sfx.unlock();
    this.gesture.down(p.id, { x: p.x, y: p.y, t: performance.now() });
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (!this.cam || !p.isDown) return;
    const a = this.gesture.move(p.id, { x: p.x, y: p.y, t: performance.now() }, this.cam.scale);
    if (a) this.act(a, p);
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (!this.cam) {
      this.gesture.cancel(p.id);
      return;
    }
    const a = this.gesture.up(p.id, { x: p.x, y: p.y, t: performance.now() }, this.cam.scale);
    if (a) this.act(a, p);
  }

  /**
   * One action. Predicted (pose at once, sound, haptic) only when this phone is, or is about to be, in
   * control; always sent: the server decides.
   */
  private act(a: ChaseAction, p: Phaser.Input.Pointer | null): void {
    const f = this.frame;
    const track = this.track;
    const now = performance.now();
    const ok = !!f && !!track && mayAct(f, track, this.slot);
    if (ok && f && this.predictor.input(a, now, f.ghost)) {
      this.ownSoundAt = now;
      sfx.bump();
      hapticLight();
    }
    if (p && this.cam) {
      const wx = this.cam.viewX + p.x / this.cam.scale;
      const wy = this.cam.viewY + p.y / this.cam.scale;
      this.ripple(wx, wy, ok);
    }
    if (a === 'jump') this.opts.source.jump();
    else this.opts.source.slide();
  }
}
