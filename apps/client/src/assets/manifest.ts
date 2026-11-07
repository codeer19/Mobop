// Production asset manifest. The v2 entries (ball, characters.sheets, sprites.teamBase, sprites.youPointer)
// were promoted from design-preview/v2 by tools/asset-forge/src/promote-v2.mjs because the user requested this art for the v2 gameplay on 2026-11-07; visual review is still PENDING.
// Every asset here was copied from design-preview/ at commit 8b7ab45
// (M1 visual direction v1, approved by the user on 2026-11-07). App code must load art only
// through this file. Pixel sizes below were read from the PNG headers, not guessed.
//
// Raster art is the @2x export unless the name says otherwise. `width`/`height` are the real
// pixel size of the file; divide by `scale` to get the 1x design size (390 × 844 phone).

import mobopWordmark from './brand/mobop-wordmark@2x.png';
import slimeVolleyLogo from './brand/slime-volley-logo@2x.png';
import gameIconSlimeVolley from './brand/game-icon-slime-volley-512.png';

import avatarBloop from './characters/avatar-bloop@2x.png';
import avatarPip from './characters/avatar-pip@2x.png';
import avatarSplash from './characters/avatar-splash@2x.png';
import avatarJam from './characters/avatar-jam@2x.png';
import avatarZest from './characters/avatar-zest@2x.png';
import bloopMain from './characters/bloop-main.png';
import bloopVictory from './characters/bloop-victory.png';
import bloopDefeat from './characters/bloop-defeat.png';
import bloopThreequarter from './characters/bloop-threequarter.png';
import pipFull from './characters/pip.png';
import splashFull from './characters/splash.png';

import ballFaces from './sprites/bloop-ball-faces-7x128@2x.png';
import bounceCycle from './sprites/bloop-bounce-cycle-8x256.png';
import bloopHit from './sprites/bloop-hit-4x256.png';
import hitSparkCoral from './sprites/hit-spark-coral-4x256.png';
import hitSparkCyan from './sprites/hit-spark-cyan-4x256.png';
import splatLime from './sprites/splat-lime-4x256.png';
import dustPuff from './sprites/dust-puff-4x128.png';
import sparkle from './sprites/sparkle@2x.png';
import confettiTile from './sprites/confetti-tile.png';
import cloud from './sprites/cloud@2x.png';
import flickHint from './sprites/flick-hint.png';

import courtPhone1 from './court/court-phone-1-of-4@2x.png';
import courtPhone2 from './court/court-phone-2-of-4@2x.png';
import courtPhone3 from './court/court-phone-3-of-4@2x.png';
import courtPhone4 from './court/court-phone-4-of-4@2x.png';
import netHalfLeftEdge from './court/net-half-left-edge@2x.png';
import netHalfRightEdge from './court/net-half-right-edge@2x.png';
import floorCoral from './court/floor-coral@2x.png';
import floorCyan from './court/floor-cyan@2x.png';

import menuBg from './ui/menu-bg@2x.png';
import lobbyBg from './ui/lobby-bg@2x.png';
import iconBack from './ui/icons/back.svg';
import iconCheck from './ui/icons/check.svg';
import iconClose from './ui/icons/close.svg';
import iconCrown from './ui/icons/crown.svg';
import iconGear from './ui/icons/gear.svg';
import iconHand from './ui/icons/hand.svg';
import iconHome from './ui/icons/home.svg';
import iconLink from './ui/icons/link.svg';
import iconPlay from './ui/icons/play.svg';
import iconPlus from './ui/icons/plus.svg';
import iconQr from './ui/icons/qr.svg';
import iconReplay from './ui/icons/replay.svg';
import iconShare from './ui/icons/share.svg';
import iconSound from './ui/icons/sound.svg';

// v2 (volleyball + slime players)
import volleyball from './sprites/volleyball@2x.png';
import volleyballSpin8x128 from './sprites/volleyball-spin-8x128@2x.png';
import volleyballHit4x128 from './sprites/volleyball-hit-4x128@2x.png';
import volleyballFast192x128 from './sprites/volleyball-fast-192x128@2x.png';
import volleyballTrail256x64 from './sprites/volleyball-trail-256x64@2x.png';
import volleyballSquashStretch2x128 from './sprites/volleyball-squash-stretch-2x128@2x.png';
import teamBaseCoral from './sprites/team-base-coral@2x.png';
import teamBaseCyan from './sprites/team-base-cyan@2x.png';
import youPointer from './sprites/you-pointer@2x.png';
import bloopSheetGrid6x2 from './characters/sheets/bloop-sheet-grid6x2@2x.png';
import pipSheetGrid6x2 from './characters/sheets/pip-sheet-grid6x2@2x.png';
import splashSheetGrid6x2 from './characters/sheets/splash-sheet-grid6x2@2x.png';
import jamSheetGrid6x2 from './characters/sheets/jam-sheet-grid6x2@2x.png';
import zestSheetGrid6x2 from './characters/sheets/zest-sheet-grid6x2@2x.png';

/** A single image. */
export interface ImageAsset {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  /** Export scale: 2 for @2x files, 1 otherwise. */
  readonly scale: number;
}

/** A horizontal strip sprite sheet (one row, frames left to right). */
export interface SheetAsset {
  readonly url: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly frameCount: number;
  /** Optional names for each frame, in frame order. */
  readonly frames?: readonly string[];
}

// v2 (volleyball + slime players): requested by the user 2026-11-07, visual review PENDING.
export const SLIME_ANIMS = ['idle', 'dash', 'jump', 'fall', 'land', 'hit', 'sad', 'victory'] as const;
export type SlimeAnim = (typeof SLIME_ANIMS)[number];

/**
 * A slime player sheet: a grid of square cells read row-major (Phaser spritesheet frame order).
 * Every cell faces right (mirror for left) and has the feet at (anchorX, anchorY). No floor
 * shadow is baked in; draw the team base under the feet instead.
 */
export interface CharacterSheetAsset {
  readonly url: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly frameCount: number;
  readonly columns: number;
  readonly scale: number;
  /** Frame indices per animation. */
  readonly frames: Readonly<Record<SlimeAnim, readonly number[]>>;
  /** Feet position inside a cell, px of this file. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Width of the slime body in the rest pose, px of this file (map PLAYER_RADIUS_MM onto this). */
  readonly bodyWidth: number;
}

/** Ball sprite: `diameter` is the outlined silhouette in px of this file (map 2 × BALL_RADIUS_MM onto it). */
export interface BallImageAsset extends ImageAsset { readonly diameter: number }
export interface BallSheetAsset extends SheetAsset { readonly diameter: number; readonly scale: number }
export interface BallAssets {
  readonly main: BallImageAsset;
  /** Seams rolling about the ball's own axis, 15° per frame; the pattern loops after the last frame. */
  readonly spin: BallSheetAsset;
  /** Hit from the left: squash, rebound, burst ring. Ball centre = cell centre. */
  readonly hit: BallSheetAsset;
  /** Moving towards +x (rotate to the velocity); the ball centre is at 130/192 of the width. */
  readonly fast: BallImageAsset;
  /** Ribbon with its head on the right edge; rotate to the velocity, head at the ball centre. */
  readonly trail: ImageAsset;
  /** Frame 0 = squash (floor bounce), frame 1 = stretch, both vertical. */
  readonly squash: BallSheetAsset;
}

/** Bloop's in-game face atlas; frame index = position in `BALL_FACES`. */
export const BALL_FACES = ['neutral', 'happy', 'excited', 'angry', 'shocked', 'sad', 'mischievous'] as const;
export type BallFace = (typeof BALL_FACES)[number];

export const ASSETS = {
  brand: {
    wordmark: { url: mobopWordmark, width: 2400, height: 840, scale: 2 },
    slimeVolleyLogo: { url: slimeVolleyLogo, width: 2200, height: 1640, scale: 2 },
    gameIconSlimeVolley: { url: gameIconSlimeVolley, width: 512, height: 512, scale: 1 },
  },
  characters: {
    /** v2 slime player sheets (one per avatar). */
    sheets: {
      bloop: { url: bloopSheetGrid6x2, frameWidth: 384, frameHeight: 384, frameCount: 11, columns: 6, scale: 2, frames: { idle: [0, 1, 2], dash: [3, 4], jump: [5], fall: [6], land: [7], hit: [8], sad: [9], victory: [10] }, anchorX: 192, anchorY: 356, bodyWidth: 222 },
      pip: { url: pipSheetGrid6x2, frameWidth: 384, frameHeight: 384, frameCount: 11, columns: 6, scale: 2, frames: { idle: [0, 1, 2], dash: [3, 4], jump: [5], fall: [6], land: [7], hit: [8], sad: [9], victory: [10] }, anchorX: 192, anchorY: 356, bodyWidth: 222 },
      splash: { url: splashSheetGrid6x2, frameWidth: 384, frameHeight: 384, frameCount: 11, columns: 6, scale: 2, frames: { idle: [0, 1, 2], dash: [3, 4], jump: [5], fall: [6], land: [7], hit: [8], sad: [9], victory: [10] }, anchorX: 192, anchorY: 356, bodyWidth: 222 },
      jam: { url: jamSheetGrid6x2, frameWidth: 384, frameHeight: 384, frameCount: 11, columns: 6, scale: 2, frames: { idle: [0, 1, 2], dash: [3, 4], jump: [5], fall: [6], land: [7], hit: [8], sad: [9], victory: [10] }, anchorX: 192, anchorY: 356, bodyWidth: 222 },
      zest: { url: zestSheetGrid6x2, frameWidth: 384, frameHeight: 384, frameCount: 11, columns: 6, scale: 2, frames: { idle: [0, 1, 2], dash: [3, 4], jump: [5], fall: [6], land: [7], hit: [8], sad: [9], victory: [10] }, anchorX: 192, anchorY: 356, bodyWidth: 222 },
    },
    avatars: {
      bloop: { url: avatarBloop, width: 256, height: 256, scale: 2 },
      pip: { url: avatarPip, width: 256, height: 256, scale: 2 },
      splash: { url: avatarSplash, width: 256, height: 256, scale: 2 },
      jam: { url: avatarJam, width: 256, height: 256, scale: 2 },
      zest: { url: avatarZest, width: 256, height: 256, scale: 2 },
    },
    /** Hero illustration (three-quarter view, waving, with sparkles). */
    bloopMain: { url: bloopMain, width: 1024, height: 1024, scale: 1 },
    bloopVictory: { url: bloopVictory, width: 512, height: 512, scale: 1 },
    bloopDefeat: { url: bloopDefeat, width: 512, height: 512, scale: 1 },
    /** Happy, three-quarter view. */
    bloopHappy: { url: bloopThreequarter, width: 512, height: 512, scale: 1 },
    pip: { url: pipFull, width: 512, height: 512, scale: 1 },
    splash: { url: splashFull, width: 512, height: 512, scale: 1 },
  },
  sprites: {
    /** v2: flat ellipse drawn under each slime's feet, in its team colour. */
    teamBase: {
      coral: { url: teamBaseCoral, width: 256, height: 64, scale: 2 },
      cyan: { url: teamBaseCyan, width: 256, height: 64, scale: 2 },
    },
    /** v2: "YOU" pointer shown above the local player's slime; tip at bottom-centre. */
    youPointer: { url: youPointer, width: 144, height: 104, scale: 2 },
    /** Bloop as the ball, front view, no floor shadow. 7 frames of 256 × 256 (1792 × 256). */
    ballFaces: { url: ballFaces, frameWidth: 256, frameHeight: 256, frameCount: 7, frames: BALL_FACES },
    /** 8-frame bounce loop with floor shadow (2048 × 256). */
    bounce: { url: bounceCycle, frameWidth: 256, frameHeight: 256, frameCount: 8 },
    /** 4-frame hit reaction; frame 2 includes a coral spark (1024 × 256). */
    hit: { url: bloopHit, frameWidth: 256, frameHeight: 256, frameCount: 4 },
    hitSparkCoral: { url: hitSparkCoral, frameWidth: 256, frameHeight: 256, frameCount: 4 },
    hitSparkCyan: { url: hitSparkCyan, frameWidth: 256, frameHeight: 256, frameCount: 4 },
    splat: { url: splatLime, frameWidth: 256, frameHeight: 256, frameCount: 4 },
    /** 512 × 128. */
    dustPuff: { url: dustPuff, frameWidth: 128, frameHeight: 128, frameCount: 4 },
    sparkle: { url: sparkle, width: 192, height: 192, scale: 2 },
    /** Repeating confetti pattern tile. */
    confettiTile: { url: confettiTile, width: 512, height: 512, scale: 1 },
    cloud: { url: cloud, width: 440, height: 220, scale: 2 },
    flickHint: { url: flickHint, width: 240, height: 240, scale: 1 },
  },
  ball: {
    main: { url: volleyball, width: 512, height: 512, scale: 2, diameter: 500 },
    spin: { url: volleyballSpin8x128, frameWidth: 256, frameHeight: 256, frameCount: 8, diameter: 248, scale: 2 },
    hit: { url: volleyballHit4x128, frameWidth: 256, frameHeight: 256, frameCount: 4, diameter: 168, scale: 2 },
    fast: { url: volleyballFast192x128, width: 384, height: 256, scale: 2, diameter: 200 },
    trail: { url: volleyballTrail256x64, width: 512, height: 128, scale: 2 },
    squash: { url: volleyballSquashStretch2x128, frameWidth: 256, frameHeight: 256, frameCount: 2, diameter: 200, scale: 2 },
  },
  court: {
    /** Full-phone backgrounds (sky, hills, floor, team band), index 0 = leftmost phone. 780 × 1688 each. */
    phones: [
      { url: courtPhone1, width: 780, height: 1688, scale: 2 },
      { url: courtPhone2, width: 780, height: 1688, scale: 2 },
      { url: courtPhone3, width: 780, height: 1688, scale: 2 },
      { url: courtPhone4, width: 780, height: 1688, scale: 2 },
    ],
    /** Transparent full-phone overlays; the post sits on the named edge. */
    netHalfLeftEdge: { url: netHalfLeftEdge, width: 780, height: 1688, scale: 2 },
    netHalfRightEdge: { url: netHalfRightEdge, width: 780, height: 1688, scale: 2 },
    floorCoral: { url: floorCoral, width: 780, height: 200, scale: 2 },
    floorCyan: { url: floorCyan, width: 780, height: 200, scale: 2 },
  },
  ui: {
    menuBackground: { url: menuBg, width: 780, height: 1688, scale: 2 },
    lobbyBackground: { url: lobbyBg, width: 780, height: 1688, scale: 2 },
    /** 24 × 24 viewBox, ink fill. */
    icons: {
      back: iconBack,
      check: iconCheck,
      close: iconClose,
      crown: iconCrown,
      gear: iconGear,
      hand: iconHand,
      home: iconHome,
      link: iconLink,
      play: iconPlay,
      plus: iconPlus,
      qr: iconQr,
      replay: iconReplay,
      share: iconShare,
      sound: iconSound,
    },
  },
} as const satisfies {
  brand: Record<string, ImageAsset>;
  characters: { avatars: Record<string, ImageAsset>; sheets: Record<string, CharacterSheetAsset> } & Record<string, ImageAsset | Record<string, ImageAsset> | Record<string, CharacterSheetAsset>>;
  sprites: Record<string, ImageAsset | SheetAsset | Record<string, ImageAsset>>;
  ball: BallAssets;
  court: { phones: readonly ImageAsset[] } & Record<string, ImageAsset | readonly ImageAsset[]>;
  ui: { icons: Record<string, string> } & Record<string, ImageAsset | Record<string, string>>;
};

export type AvatarId = keyof typeof ASSETS.characters.avatars;
export type UiIconId = keyof typeof ASSETS.ui.icons;

/** Font family names registered by `./fonts.css`. Import that file once at app start. */
export const FONTS = { display: 'Lilita One', ui: 'Nunito' } as const;
