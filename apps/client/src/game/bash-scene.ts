import Phaser from 'phaser';
import { SPAWN_PROTECT_TICKS, insetLine, type Arena, type ArenaRect, type BashEvent, type CarColour, type RoundRect } from '@mobop/bash-sim';
import { BUMPER_BASH_META as META, bumperBashAssets as A } from '../assets/bumper-bash/manifest.js';
import type { BashFrame, BashStateSource, BashTimedEvent, RenderCar } from '../net/contract.js';
import { COLOR } from '../ui/tokens.js';
import { reportDrawnBash, setBashSceneHooks, type DrawnBash, type DrawnBashCar } from './bash-debug-hook.js';
import { BashGesture } from './bash-gesture.js';
import { BashPredictor } from './bash-prediction.js';
import {
  BASH_MM_PER_PX2X,
  CAR_ANIMS,
  FLOOR_TILE_MM,
  NEXT_LINE_INSET_MM,
  carOverlapsView,
  carRotation,
  chevronLayout,
  chooseCarAnim,
  dashLayout,
  floorTiles,
  impactPower,
  impactSize,
  lightLayout,
  lightPhase,
  nextLine,
  padLayout,
  protectedAlpha,
  rimLayout,
  spinMirrored,
  tileGrid,
  type CarAnim,
  type CarTimers,
  type LightSpot,
  type RimKey,
  type ViewRect,
} from './bash-view.js';
import { makeCamera, type Camera } from './camera.js';
import { hexToInt } from './colors.js';
import { hapticImpact } from './haptics.js';
import { sfx } from './sfx.js';

export interface BashSceneOptions {
  source: BashStateSource;
  /** Canvas px per CSS px. */
  dpr: number;
  onEvent?: (e: BashTimedEvent) => void;
  onFrame?: (f: BashFrame | null) => void;
}

/** World mm per file px of the @2x art. */
const S = BASH_MM_PER_PX2X;
/** Tiles are drawn this much (mm) larger than their pitch so antialiased edges never show a hairline seam. */
const SEAM_MM = 0.25;
const RIPPLE_MS = 260;
const SKID_POOL = 10;
const SKID_MS = 1000;
const OWN_SOUND_MS = 600;

const DEPTH = { void: 0, floor: 1, logo: 2, band: 3, dashes: 4, rim: 5, lights: 6, chevrons: 7, skid: 8, shadow: 9, car: 10, bubble: 11, fx: 12, text: 13 } as const;

type AssetKey = keyof typeof A;
const tex = (k: AssetKey) => `bb-${k}`;
type FxName = keyof typeof FX_ASSET;
const FX_ASSET = {
  'impact-small': 'fxImpactSmall',
  'impact-medium': 'fxImpactMedium',
  'impact-big': 'fxImpactBig',
  'dust-puff': 'fxDustPuff',
  'ko-burst': 'fxKoBurst',
  'fall-poof': 'fxFallPoof',
  'spawn-sparkle': 'fxSpawnSparkle',
  'confetti-burst': 'fxConfettiBurst',
  'spawn-bubble': 'fxSpawnBubble',
} as const satisfies Record<string, AssetKey>;
const ATLAS: Record<CarColour, AssetKey> = { red: 'atlasRed', blue: 'atlasBlue', green: 'atlasGreen', orange: 'atlasOrange' };
const COLOURS: readonly CarColour[] = ['red', 'blue', 'green', 'orange'];
const IMAGES: readonly AssetKey[] = [
  'carShadow', 'rimTop', 'rimRight', 'rimBottom', 'rimLeft', 'cornerTl', 'cornerTr', 'cornerBr', 'cornerBl', 'floor', 'void',
  'lightOn', 'lightOff', 'pad', 'centreLogo', 'shrinkLine', 'skidStraight', 'skidCurve',
];
const animKey = (c: CarColour, a: CarAnim) => `bb-${c}-${a}`;
const fxKey = (n: FxName) => `bbfx-${n}`;
const animMs = (a: CarAnim) => (META.car.anims[a].frames / META.car.anims[a].fps) * 1000;
const CELL = META.car.cell;

interface CarView {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image;
  bubble: Phaser.GameObjects.Sprite;
  timers: CarTimers;
  prevState: RenderCar['state'] | null;
  lastX: number;
  lastY: number;
  drawn: DrawnBashCar;
}

/**
 * Renders this phone's rect of the Bumper Bash arena. Contains no rules: everything comes from the
 * BashStateSource; swipes are forwarded as drive intents. Only this phone's car is predicted (BashPredictor).
 */
export class BashScene extends Phaser.Scene {
  private readonly opts: BashSceneOptions;
  private arena: Arena | null = null;
  private rect: ArenaRect | null = null;
  private cam: Camera | null = null;
  private view: ViewRect = { x: 0, y: 0, w: 1, h: 1 };
  private frame: BashFrame | null = null;
  private readonly predictor = new BashPredictor();
  private readonly gesture = new BashGesture();
  private readonly cars = new Map<string, CarView>();
  private readonly drawn: DrawnBash = { cars: [] };
  // static layers
  private readonly voidTiles: Phaser.GameObjects.Image[] = [];
  private readonly floorTiles: Phaser.GameObjects.Image[] = [];
  private floor!: Phaser.GameObjects.Container;
  private floorMask!: Phaser.GameObjects.Graphics;
  private logo: Phaser.GameObjects.Image | null = null;
  // line-dependent layers (pooled; relaid out when the line moves)
  private readonly rim: Phaser.GameObjects.Image[] = [];
  private readonly rimLights: Phaser.GameObjects.Image[] = [];
  private lightSpots: LightSpot[] = [];
  private lightShown: 0 | 1 | 'all' | null = null;
  private readonly pads: Phaser.GameObjects.Image[] = [];
  private readonly dashes: Phaser.GameObjects.Image[] = [];
  private readonly chevrons: Phaser.GameObjects.Sprite[] = [];
  private band!: Phaser.GameObjects.Graphics;
  private lastLine: RoundRect | null = null;
  private lastOvertime = false;
  // FX
  private readonly fxFree = new Map<FxName, Phaser.GameObjects.Sprite[]>();
  private readonly skids: Phaser.GameObjects.Image[] = [];
  private skidNext = 0;
  private readonly koTexts: Phaser.GameObjects.Text[] = [];
  private koNext = 0;
  private ownSoundAt = -Infinity;
  private confettiDone = false;

  constructor(opts: BashSceneOptions) {
    super({ key: 'bash' });
    this.opts = opts;
  }

  preload(): void {
    for (const k of IMAGES) this.load.image(tex(k), A[k].url);
    const cell = CELL.width * 2;
    for (const c of COLOURS) this.load.spritesheet(tex(ATLAS[c]), A[ATLAS[c]].url, { frameWidth: cell, frameHeight: cell });
    for (const n of Object.keys(FX_ASSET) as FxName[]) {
      const a = A[FX_ASSET[n]];
      this.load.spritesheet(tex(FX_ASSET[n]), a.url, { frameWidth: a.height, frameHeight: a.height });
    }
    this.load.spritesheet(tex('shrinkChevron'), A.shrinkChevron.url, { frameWidth: A.shrinkChevron.width / 2, frameHeight: A.shrinkChevron.height });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLOR.grape900);
    for (const c of COLOURS) {
      for (const a of CAR_ANIMS) {
        const m = META.car.anims[a];
        this.anims.create({ key: animKey(c, a), frames: this.anims.generateFrameNumbers(tex(ATLAS[c]), { frames: [...m.atlasFrames] }), frameRate: m.fps, repeat: m.loop ? -1 : 0 });
      }
    }
    for (const n of Object.keys(FX_ASSET) as FxName[]) {
      const m = META.fx[n];
      this.anims.create({ key: fxKey(n), frames: this.anims.generateFrameNumbers(tex(FX_ASSET[n]), { start: 0, end: m.frames - 1 }), frameRate: m.fps, repeat: m.loop ? -1 : 0 });
    }
    this.anims.create({ key: 'bb-chevron', frames: this.anims.generateFrameNumbers(tex('shrinkChevron'), { start: 0, end: 1 }), frameRate: META.arena.overtime.chevronFps, repeat: -1 });

    this.floor = this.add.container(0, 0).setDepth(DEPTH.floor);
    this.floorMask = this.make.graphics({}, false);
    this.floor.setMask(this.floorMask.createGeometryMask());
    this.band = this.add.graphics().setDepth(DEPTH.band);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onUp(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.onUp(p));

    setBashSceneHooks({ drive: (vx, vy) => this.act(vx, vy, null), frame: () => this.frame });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      setBashSceneHooks(null);
      reportDrawnBash(null);
    });
  }

  override update(): void {
    const now = performance.now();
    const source = this.opts.source;
    const arena = source.arena();
    if (arena && arena !== this.arena) this.build(arena);
    this.updateCamera();
    const f = source.sample(now);
    this.frame = f;
    this.opts.onFrame?.(f);
    for (const e of source.drainEvents()) {
      this.playEvent(e.event, now, f);
      this.opts.onEvent?.(e);
    }
    if (!f || !this.arena || !this.rect) {
      for (const v of this.cars.values()) this.hideCar(v);
      this.predictor.reset();
      reportDrawnBash(this.drawn);
      return;
    }
    if (f.phase === 'countdown') this.confettiDone = false;
    this.layoutLine(f.line, f.phase === 'overtime');
    this.updateLights(lightPhase(now, f.phase === 'countdown'));
    this.drawCars(f, now);
    reportDrawnBash(this.drawn);
  }

  // ---------------------------------------------------------------- layout

  private build(arena: Arena): void {
    this.arena = arena;
    const source = this.opts.source;
    let slot = source.localSlot();
    if (slot === null || slot < 0 || slot >= arena.rects.length) {
      const id = source.localPlayerId();
      slot = Math.max(0, arena.rects.findIndex((r) => r.playerId === id));
    }
    this.rect = arena.rects[slot] ?? null;
    this.cam = null;
    this.lastLine = null;
    this.logo?.destroy();
    const l = arena.line;
    this.logo = this.add.image((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, tex('centreLogo')).setScale(S).setDepth(DEPTH.logo);
    this.updateCamera();
  }

  private updateCamera(): void {
    if (!this.rect || !this.arena) return;
    const { width, height } = this.scale;
    const c = this.cam;
    if (c && Math.abs(c.viewW * c.scale - width) < 0.5 && Math.abs(c.viewH * c.scale - height) < 0.5) return;
    this.cam = makeCamera(this.rect, width, height);
    const cam = this.cam;
    this.view = { x: cam.viewX, y: cam.viewY, w: cam.viewW, h: cam.viewH };
    const main = this.cameras.main;
    main.setZoom(cam.scale);
    main.centerOn(cam.viewX + cam.viewW / 2, cam.viewY + cam.viewH / 2);
    // void over the whole view, floor tiles by world position (both pooled; rebuilt only on a resize)
    const t = FLOOR_TILE_MM;
    const k = S * ((t + SEAM_MM) / t);
    const voids = tileGrid(cam.viewX - 1, cam.viewY - 1, cam.viewX + cam.viewW + 1, cam.viewY + cam.viewH + 1);
    this.fillPool(this.voidTiles, voids, (p) => this.add.image(p.x, p.y, tex('void')).setOrigin(0, 0).setScale(k).setDepth(DEPTH.void));
    const floors = floorTiles(this.arena.line, { x: cam.viewX - 1, y: cam.viewY, w: cam.viewW + 2, h: cam.viewH });
    this.fillPool(this.floorTiles, floors, (p) => {
      const img = this.add.image(p.x, p.y, tex('floor')).setOrigin(0, 0).setScale(k);
      this.floor.add(img);
      return img;
    });
    this.lastLine = null;
  }

  private fillPool<T extends { x: number; y: number }>(pool: Phaser.GameObjects.Image[], spots: readonly T[], make: (p: T) => Phaser.GameObjects.Image): void {
    spots.forEach((p, i) => {
      const img = pool[i];
      if (img) img.setPosition(p.x, p.y).setVisible(true);
      else pool.push(make(p));
    });
    for (let i = spots.length; i < pool.length; i++) pool[i]!.setVisible(false);
  }

  /** Mask, rim, lights, pads and overtime marks around the current line; only when the line moved. */
  private layoutLine(line: RoundRect, overtime: boolean): void {
    const prev = this.lastLine;
    if (prev && overtime === this.lastOvertime && Math.abs(prev.x0 - line.x0) < 0.01 && Math.abs(prev.y0 - line.y0) < 0.01 && Math.abs(prev.x1 - line.x1) < 0.01 && Math.abs(prev.y1 - line.y1) < 0.01) return;
    this.lastLine = { ...line };
    this.lastOvertime = overtime;
    const view = this.view;
    const m = this.floorMask;
    m.clear();
    m.fillStyle(0xffffff, 1);
    m.fillRoundedRect(line.x0, line.y0, line.x1 - line.x0, line.y1 - line.y0, line.r);

    const pieces = rimLayout(line, view, 2);
    pieces.forEach((p, i) => {
      let img = this.rim[i];
      if (!img) {
        img = this.add.image(0, 0, tex(p.key)).setOrigin(0, 0).setScale(S).setDepth(DEPTH.rim);
        this.rim.push(img);
      }
      if (img.texture.key !== tex(p.key as RimKey)) img.setTexture(tex(p.key));
      img.setPosition(p.x, p.y).setVisible(true);
      if (p.crop) img.setCrop(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
      else img.setCrop();
    });
    for (let i = pieces.length; i < this.rim.length; i++) this.rim[i]!.setVisible(false);

    this.lightSpots = lightLayout(line, view, 2);
    this.fillPool(this.rimLights, this.lightSpots, (p) => this.add.image(p.x, p.y, tex('lightOn')).setScale(S).setDepth(DEPTH.lights));
    this.lightShown = null;
    const pads = padLayout(line);
    this.fillPool(this.pads, pads, (p) => this.add.image(p.x, p.y, tex('pad')).setScale(S).setDepth(DEPTH.lights));
    pads.forEach((p, i) => this.pads[i]!.setRotation(p.rotation));

    // overtime: darken the strip that goes next, dash the next line, chevrons pointing inward
    this.band.clear();
    const next = overtime ? nextLine(line) : null;
    if (next) {
      const mid = insetLine(line, NEXT_LINE_INSET_MM / 2);
      this.band.lineStyle(NEXT_LINE_INSET_MM, hexToInt(COLOR.grape900), 0.35);
      this.band.strokeRoundedRect(mid.x0, mid.y0, mid.x1 - mid.x0, mid.y1 - mid.y0, mid.r);
    }
    const dashes = next ? dashLayout(next, view) : [];
    this.fillPool(this.dashes, dashes, (p) => this.add.image(p.x, p.y, tex('shrinkLine')).setScale(S).setDepth(DEPTH.dashes));
    dashes.forEach((p, i) => this.dashes[i]!.setRotation(p.rotation));
    const chev = overtime && this.rect ? chevronLayout(line, [this.rect]) : [];
    chev.forEach((p, i) => {
      let s = this.chevrons[i];
      if (!s) {
        s = this.add.sprite(0, 0, tex('shrinkChevron'), 0).setScale(S).setDepth(DEPTH.chevrons);
        s.play('bb-chevron');
        this.chevrons.push(s);
      }
      s.setPosition(p.x, p.y).setRotation(p.rotation).setVisible(true);
    });
    for (let i = chev.length; i < this.chevrons.length; i++) this.chevrons[i]!.setVisible(false);
  }

  private updateLights(phase: 0 | 1 | 'all'): void {
    if (phase === this.lightShown) return;
    this.lightShown = phase;
    this.lightSpots.forEach((s, i) => {
      const on = phase === 'all' || s.parity === phase;
      this.rimLights[i]?.setTexture(tex(on ? 'lightOn' : 'lightOff'));
    });
  }

  // ---------------------------------------------------------------- cars

  private carView(c: RenderCar): CarView {
    let v = this.cars.get(c.playerId);
    if (v) return v;
    const shadow = this.add.image(0, 0, tex('carShadow')).setOrigin(42 / 96, 38 / 96).setScale(S).setDepth(DEPTH.shadow).setVisible(false);
    const sprite = this.add.sprite(0, 0, tex(ATLAS[c.colour]), 0).setOrigin(CELL.anchorX / CELL.width, CELL.anchorY / CELL.height).setScale(S).setDepth(DEPTH.car).setVisible(false);
    const bubble = this.add.sprite(0, 0, tex('fxSpawnBubble'), 0).setScale(S).setDepth(DEPTH.bubble).setVisible(false);
    const drawn: DrawnBashCar = { playerId: c.playerId, x: 0, y: 0, angle: 0, visible: false };
    v = { sprite, shadow, bubble, timers: { accelerateUntil: 0, impactUntil: 0, knockbackUntil: 0, respawnUntil: 0 }, prevState: null, lastX: c.x, lastY: c.y, drawn };
    this.cars.set(c.playerId, v);
    this.drawn.cars.push(drawn);
    return v;
  }

  private hideCar(v: CarView): void {
    v.sprite.setVisible(false);
    v.shadow.setVisible(false);
    v.bubble.setVisible(false);
    v.drawn.visible = false;
  }

  private drawCars(f: BashFrame, now: number): void {
    const localId = this.opts.source.localPlayerId();
    const freeze = f.paused;
    for (const c of f.cars) {
      const v = this.carView(c);
      const d = c.playerId === localId ? this.predictor.apply(now, c) : c;
      // state changes: poof where the fall ended, the respawn drop-in
      if (v.prevState === 'falling' && c.state !== 'falling') this.fx('fall-poof', v.lastX, v.lastY);
      if (v.prevState === 'respawning' && c.state === 'drive' && now >= v.timers.respawnUntil) {
        v.timers.respawnUntil = now + animMs('respawn');
        this.fx('spawn-sparkle', c.x, c.y);
      }
      v.prevState = c.state;
      const victory = f.phase === 'over' && f.winner === c.playerId;
      if (victory && !this.confettiDone) {
        this.confettiDone = true;
        this.fx('confetti-burst', d.x, d.y);
      }
      const anim = chooseCarAnim({ state: c.state, vx: d.vx, vy: d.vy, spin: d.spin }, now, v.timers, victory);
      const visible = anim !== null && carOverlapsView(this.view, d.x, d.y);
      v.drawn.x = d.x;
      v.drawn.y = d.y;
      v.drawn.visible = visible;
      if (!visible || anim === null) {
        this.hideCar(v);
        continue;
      }
      v.lastX = d.x;
      v.lastY = d.y;
      const rotation = carRotation({ state: c.state, angle: d.angle, x: d.x, y: d.y }, f.line);
      v.drawn.angle = rotation;
      const key = animKey(c.colour, anim);
      v.drawn.anim = key;
      const s = v.sprite;
      if (s.anims.currentAnim?.key !== key) s.play(key);
      if (freeze) {
        if (s.anims.isPlaying) s.anims.pause();
      } else if (s.anims.isPaused) s.anims.resume();
      s.setVisible(true).setPosition(d.x, d.y).setRotation(rotation).setFlipY(spinMirrored(anim, d.spin)).setAlpha(protectedAlpha(c, now, SPAWN_PROTECT_TICKS));
      v.shadow.setVisible(c.state === 'drive').setPosition(d.x, d.y);
      const bubble = c.protected && c.state === 'drive' && now >= v.timers.respawnUntil;
      v.bubble.setVisible(bubble);
      if (bubble) {
        v.bubble.setPosition(d.x, d.y);
        if (!v.bubble.anims.isPlaying) v.bubble.play(fxKey('spawn-bubble'));
      }
    }
  }

  // ---------------------------------------------------------------- events + FX

  private shows(x: number, y: number, margin = 14): boolean {
    return carOverlapsView(this.view, x, y, margin);
  }

  private carOf(f: BashFrame | null, id: string): RenderCar | undefined {
    return f?.cars.find((c) => c.playerId === id);
  }

  private playEvent(e: BashEvent, now: number, f: BashFrame | null): void {
    const localId = this.opts.source.localPlayerId();
    switch (e.type) {
      case 'countdown':
        sfx.blip();
        break;
      case 'go':
        sfx.go();
        break;
      case 'drive': {
        const c = this.carOf(f, e.playerId);
        const v = this.cars.get(e.playerId);
        if (e.playerId === localId) this.predictor.confirm(now);
        if (!c || !v) break;
        v.timers.accelerateUntil = now + animMs('accelerate');
        const sp = Math.hypot(e.vx, e.vy) || 1;
        const bx = c.x - (e.vx / sp) * 7;
        const by = c.y - (e.vy / sp) * 7;
        if (this.shows(bx, by)) this.fx('dust-puff', bx, by);
        // a hard turn leaves a curved skid (sparingly: only at speed against the motion)
        const v0 = Math.hypot(c.vx, c.vy);
        if (v0 > 80 && (c.vx * e.vx + c.vy * e.vy) / (v0 * sp) < 0.5) this.skid('skidCurve', c.x, c.y, c.angle);
        if (e.playerId !== localId && this.shows(c.x, c.y) && now - this.ownSoundAt > OWN_SOUND_MS) sfx.thud();
        break;
      }
      case 'bump': {
        const size = impactSize(e.impulse);
        const power = impactPower(e.impulse);
        const here = this.shows(e.x, e.y);
        for (const id of [e.a, e.b]) {
          const v = this.cars.get(id);
          if (v) {
            v.timers.impactUntil = now + animMs('impact');
            if (size === 'big') v.timers.knockbackUntil = now + animMs('knockback');
          }
          const c = this.carOf(f, id);
          if (c && size !== 'small') this.skid('skidStraight', c.x, c.y, c.angle);
        }
        if (e.a === localId || e.b === localId) {
          this.predictor.interrupt(now);
          hapticImpact(power);
        }
        if (here) {
          this.fx(`impact-${size}`, e.x, e.y);
          sfx.hit(power);
          if (size === 'big') this.cameras.main.shake(120, 0.004);
        }
        break;
      }
      case 'ko':
        if (this.shows(e.x, e.y, 20)) {
          this.fx('ko-burst', e.x, e.y);
          this.koText(e.x, e.y);
          sfx.floor();
        }
        if (e.playerId === localId) {
          this.predictor.reset();
          hapticImpact(0.8);
        }
        break;
      case 'respawn': {
        const v = this.cars.get(e.playerId);
        if (v) v.timers.respawnUntil = now + animMs('respawn');
        if (this.shows(e.x, e.y)) this.fx('spawn-sparkle', e.x, e.y);
        break;
      }
      case 'out':
        sfx.point(false);
        break;
      case 'overtime':
        sfx.go();
        break;
      case 'matchEnd':
        sfx.point(e.winner === localId);
        break;
      default:
        break;
    }
  }

  private fx(name: FxName, x: number, y: number): void {
    if (!this.shows(x, y, 20)) return;
    let list = this.fxFree.get(name);
    if (!list) {
      list = [];
      this.fxFree.set(name, list);
    }
    const s = list.pop() ?? this.add.sprite(0, 0, tex(FX_ASSET[name]), 0).setScale(S).setDepth(DEPTH.fx);
    s.setPosition(x, y).setVisible(true).setRotation(0);
    s.play(fxKey(name));
    const pool = list;
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      s.setVisible(false);
      pool.push(s);
    });
  }

  private skid(key: 'skidStraight' | 'skidCurve', x: number, y: number, angle: number): void {
    if (!this.shows(x, y)) return;
    let img = this.skids[this.skidNext];
    if (!img) {
      img = this.add.image(0, 0, tex(key)).setScale(S).setDepth(DEPTH.skid);
      this.skids[this.skidNext] = img;
    } else {
      this.tweens.killTweensOf(img);
      img.setTexture(tex(key));
    }
    this.skidNext = (this.skidNext + 1) % SKID_POOL;
    img.setPosition(x, y).setRotation(angle).setAlpha(1).setVisible(true);
    this.tweens.add({ targets: img, alpha: 0, duration: SKID_MS, ease: 'Quad.easeIn' });
  }

  /** "KO!" is live text over the burst (Lilita One 48, ink outline 5, drop 4 at 1x). */
  private koText(x: number, y: number): void {
    let t = this.koTexts[this.koNext];
    if (!t) {
      t = this.add
        .text(0, 0, 'KO!', { fontFamily: "'Lilita One', 'Nunito', sans-serif", fontSize: '96px', color: COLOR.cream50, stroke: COLOR.ink, strokeThickness: 20 })
        .setOrigin(0.5, 0.55)
        .setShadow(0, 8, COLOR.ink, 0, true, true)
        .setDepth(DEPTH.text);
      this.koTexts[this.koNext] = t;
    } else this.tweens.killTweensOf(t);
    this.koNext = (this.koNext + 1) % 2;
    t.setPosition(x, y).setVisible(true).setAlpha(1).setScale(S * 0.5);
    this.tweens.add({ targets: t, scale: S, duration: 160, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: 650, duration: 250, onComplete: () => t.setVisible(false) });
  }

  private ripple(x: number, y: number): void {
    const cam = this.cam;
    if (!cam) return;
    const css = this.opts.dpr / cam.scale;
    const g = this.add.graphics().setDepth(DEPTH.fx).setPosition(x, y).setAlpha(0.7);
    const r = 13 * css;
    g.lineStyle(8 * css, hexToInt(COLOR.ink), 1);
    g.strokeCircle(0, 0, r);
    g.lineStyle(4 * css, hexToInt(COLOR.cream50), 1);
    g.strokeCircle(0, 0, r);
    g.setScale(0.6);
    this.tweens.add({ targets: g, scale: 1.1, alpha: 0, duration: RIPPLE_MS, ease: 'Quad.easeOut', onComplete: () => g.destroy() });
  }

  // ---------------------------------------------------------------- input

  private onDown(p: Phaser.Input.Pointer): void {
    sfx.unlock();
    this.gesture.down(p.id, { x: p.x, y: p.y, t: performance.now() });
    if (this.cam) this.ripple(this.cam.viewX + p.x / this.cam.scale, this.cam.viewY + p.y / this.cam.scale);
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (!this.cam || !p.isDown) return;
    const g = this.gesture.move(p.id, { x: p.x, y: p.y, t: performance.now() }, this.cam);
    if (g) this.act(g.vx, g.vy, p);
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (!this.cam) {
      this.gesture.cancel(p.id);
      return;
    }
    const g = this.gesture.up(p.id, { x: p.x, y: p.y, t: performance.now() }, this.cam);
    if (g) this.act(g.vx, g.vy, p);
  }

  /** One swipe: predicted on this phone's car when it is driving, always sent (the server decides). */
  private act(vx: number, vy: number, _p: Phaser.Input.Pointer | null): void {
    const f = this.frame;
    const now = performance.now();
    const id = this.opts.source.localPlayerId();
    const me = f?.cars.find((c) => c.playerId === id) ?? null;
    const live = !!f && !f.paused && (f.phase === 'battle' || f.phase === 'overtime');
    if (live && this.predictor.input(vx, vy, now, me)) {
      this.ownSoundAt = now;
      sfx.bump();
    }
    this.opts.source.drive(vx, vy);
  }
}
