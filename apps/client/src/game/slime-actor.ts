import Phaser from 'phaser';
import { PLAYER_RADIUS_MM, type Team } from '@mobop/sim';
import { ASSETS, type AvatarId, type CharacterSheetAsset } from '../assets/manifest.js';
import { HIT_MS, LAND_MS, feetY, selectSlimeAnim, slimeFrame, slimeGhost, slimePlacement, slimeSquash, teamBasePose, type SlimeMotion } from './slime-view.js';

const R = PLAYER_RADIUS_MM;

export const SLIME_TEX = {
  sheet: (a: AvatarId) => `slime-${a}`,
  base: (t: Team) => `team-base-${t}`,
  you: 'you-pointer',
} as const;

export function preloadSlimes(scene: Phaser.Scene): void {
  for (const [id, s] of Object.entries(ASSETS.characters.sheets) as [AvatarId, CharacterSheetAsset][]) {
    scene.load.spritesheet(SLIME_TEX.sheet(id), s.url, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
  }
  scene.load.image(SLIME_TEX.base(0), ASSETS.sprites.teamBase.coral.url);
  scene.load.image(SLIME_TEX.base(1), ASSETS.sprites.teamBase.cyan.url);
  scene.load.image(SLIME_TEX.you, ASSETS.sprites.youPointer.url);
}

export interface SlimeBody extends SlimeMotion {
  x: number;
  y: number;
  facing: -1 | 1;
}

/**
 * One player's slime: sheet sprite anchored at the feet, team base on the floor, YOU pointer (local
 * only), and a faint afterimage at high speed. Every slime uses the same scale: the sheet's rest-pose
 * body width maps onto 2 x PLAYER_RADIUS_MM (slimePlacement), whatever the avatar or the phone.
 */
export class SlimeActor {
  private readonly sheet: CharacterSheetAsset;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly ghost: Phaser.GameObjects.Sprite;
  private readonly base: Phaser.GameObjects.Image;
  private readonly pointer: Phaser.GameObjects.Image | null;
  private landAt = -Infinity;
  private landSpeed = 0;
  private hitAt = -Infinity;
  private swipeAt = -Infinity;
  private prevGround = true;
  private lastAirVy = 0;
  private visible = true;
  private readonly born = performance.now();

  constructor(
    scene: Phaser.Scene,
    readonly id: string,
    readonly team: Team,
    avatar: AvatarId,
    local: boolean,
  ) {
    this.sheet = ASSETS.characters.sheets[avatar];
    const place = slimePlacement(this.sheet);
    this.ghost = scene.add.sprite(0, 0, SLIME_TEX.sheet(avatar), 0).setOrigin(place.originX, place.originY).setDepth(2.9).setVisible(false);
    this.sprite = scene.add.sprite(0, 0, SLIME_TEX.sheet(avatar), 0).setOrigin(place.originX, place.originY).setDepth(3);
    this.base = scene.add.image(0, 0, SLIME_TEX.base(team)).setDepth(2.5);
    this.pointer = local ? scene.add.image(0, 0, SLIME_TEX.you).setOrigin(0.5, 1).setDepth(7.5) : null;
  }

  /** Server 'land' event (remote slimes): squash with the last airborne fall speed. */
  onLand(now: number): void {
    if (now - this.landAt > LAND_MS) {
      this.landAt = now;
      this.landSpeed = Math.max(0, this.lastAirVy);
    }
  }

  onHit(now: number): void {
    this.hitAt = now;
  }

  /** Your own swipe: the very short pre-launch squash (visual only). */
  onSwipe(now: number): void {
    this.swipeAt = now;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.sprite.setVisible(v);
    this.base.setVisible(v);
    this.pointer?.setVisible(v);
    if (!v) this.ghost.setVisible(false);
  }

  /**
   * Draws the body. `landAt` / `landSpeed` override the landing detection (the predicted local slime
   * lands before the server says so). `mmPerCss` keeps the YOU pointer at its 1x design size.
   */
  update(b: SlimeBody, floorY: number, now: number, result: 'victory' | 'sad' | null, mmPerCss: number, landAt?: number, landSpeed?: number): void {
    // touch-down seen in the drawn body (works for interpolated remote slimes too)
    if (!b.onGround) this.lastAirVy = b.vy;
    else if (!this.prevGround && now - this.landAt > LAND_MS) {
      this.landAt = now;
      this.landSpeed = Math.max(0, this.lastAirVy);
    }
    this.prevGround = b.onGround;
    if (landAt !== undefined && landAt > this.landAt) {
      this.landAt = landAt;
      this.landSpeed = landSpeed ?? this.landSpeed;
    }

    const anim = selectSlimeAnim(b, { now, landUntil: this.landAt + LAND_MS, hitUntil: this.hitAt + HIT_MS, result });
    const place = slimePlacement(this.sheet);
    const sq = slimeSquash(b, {
      msSinceLand: now - this.landAt,
      landSpeed: this.landSpeed,
      msSinceSwipe: now - this.swipeAt,
      msSinceHit: now - this.hitAt,
      now: now - this.born,
    });
    const fy = feetY(b.y);
    const frame = slimeFrame(this.sheet, anim, now - this.born);
    this.sprite
      .setFrame(frame)
      .setPosition(b.x, fy)
      // cells face right; a negative x scale mirrors about the feet anchor
      .setScale(place.scale * sq.sx * b.facing, place.scale * sq.sy);

    const g = this.visible ? slimeGhost(b.vx, b.vy) : null;
    if (g) {
      this.ghost.setVisible(true).setFrame(frame).setPosition(b.x + g.dx, fy + g.dy).setAlpha(g.alpha).setScale(place.scale * sq.sx * b.facing, place.scale * sq.sy);
    } else {
      this.ghost.setVisible(false);
    }

    const bp = teamBasePose(floorY - fy);
    const bw = 2 * R * 1.25;
    const art = ASSETS.sprites.teamBase.coral;
    this.base.setPosition(b.x, floorY + 0.6).setScale((bw / art.width) * bp.scale).setAlpha(bp.alpha);

    if (this.pointer) {
      const yp = ASSETS.sprites.youPointer;
      const bob = Math.sin(now / 260) * 3 * mmPerCss;
      // 1x design size (72 x 52 css px) whatever the phone's mm scale
      // as in the v2 mock: above the head, shifted to the side away from the net
      const out = this.team === 0 ? -1 : 1;
      this.pointer.setScale(mmPerCss / yp.scale).setPosition(b.x + out * 0.45 * R, b.y - 1.9 * R + bob);
    }
  }

  /** Sprite scale actually used (tests, debug): identical for every avatar. */
  spriteScale(): number {
    return slimePlacement(this.sheet).scale;
  }

  destroy(): void {
    this.sprite.destroy();
    this.ghost.destroy();
    this.base.destroy();
    this.pointer?.destroy();
  }
}
