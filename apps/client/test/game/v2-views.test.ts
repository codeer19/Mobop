import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, MAX_SPEED, PLAYER_MAX_VX, PLAYER_RADIUS_MM } from '@mobop/sim';
import { ASSETS } from '../../src/assets/manifest.js';
import { FAST_SPEED, SPIN_REPEAT_RAD, ballLook, ballScale, hitBurstScale, shadowWidth, spinFrame, trailPose } from '../../src/game/ball-view.js';
import {
  BREATH_AMOUNT,
  BREATH_MS,
  GHOST_SPEED,
  HIT_MS,
  IDLE_SPEED,
  LAND_FULL_SPEED,
  LAND_MS,
  PRELAUNCH_MS,
  feetY,
  offscreenMarker,
  slimeGhost,
  resultPose,
  selectSlimeAnim,
  slimeFrame,
  slimePlacement,
  slimeSquash,
  slimeVisible,
  teamBasePose,
} from '../../src/game/slime-view.js';

const B = ASSETS.ball;
const sheet = ASSETS.characters.sheets.bloop;

describe('volleyball sprite math', () => {
  it('maps the manifest silhouette diameter of every ball sprite onto 2 x BALL_RADIUS_MM', () => {
    for (const d of [B.main.diameter, B.spin.diameter, B.hit.diameter, B.fast.diameter, B.squash.diameter]) {
      expect(d * ballScale(d)).toBeCloseTo(2 * BALL_RADIUS_MM);
    }
    // the 256 px spin cell is a bit larger than the 248 px ball inside it
    expect(B.spin.frameWidth * ballScale(B.spin.diameter)).toBeCloseTo((256 / 248) * 18);
  });

  it('picks spin frames from ballAngle modulo the 120 degree repeat (8 frames of 15 degrees)', () => {
    const deg = Math.PI / 180;
    expect(spinFrame(0)).toBe(0);
    expect(spinFrame(14.9 * deg)).toBe(0);
    expect(spinFrame(15.1 * deg)).toBe(1);
    expect(spinFrame(119 * deg)).toBe(7);
    expect(spinFrame(SPIN_REPEAT_RAD + 16 * deg)).toBe(1);
    expect(spinFrame(-1 * deg)).toBe(7); // negative angles wrap
    expect(spinFrame(Number.NaN)).toBe(0);
    for (let a = -10; a < 10; a += 0.37) {
      const f = spinFrame(a);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(B.spin.frameCount);
    }
  });

  it('uses the fast sprite above 70% of MAX_SPEED', () => {
    expect(FAST_SPEED).toBeCloseTo(0.7 * MAX_SPEED);
    expect(ballLook(FAST_SPEED - 1)).toBe('spin');
    expect(ballLook(FAST_SPEED)).toBe('fast');
  });

  it('trails only a moving ball, rotated to the velocity, longer and more opaque with speed', () => {
    expect(trailPose(0, 50).visible).toBe(false);
    const slow = trailPose(200, 0);
    const fast = trailPose(0, MAX_SPEED);
    expect(slow.visible && fast.visible).toBe(true);
    expect(fast.angle).toBeCloseTo(Math.PI / 2);
    expect(fast.length).toBeGreaterThan(slow.length);
    expect(fast.alpha).toBeGreaterThan(slow.alpha);
    expect(fast.alpha).toBeLessThanOrEqual(0.85);
  });

  it('shrinks the floor shadow with height and grows the hit burst with power', () => {
    expect(shadowWidth(0)).toBeGreaterThan(shadowWidth(60));
    expect(shadowWidth(1000)).toBeCloseTo(0.8 * BALL_RADIUS_MM);
    expect(hitBurstScale(0)).toBe(1);
    expect(hitBurstScale(1)).toBeGreaterThan(hitBurstScale(0.5));
    expect(hitBurstScale(5)).toBe(hitBurstScale(1));
  });
});

describe('slime animation state', () => {
  const t = (o: Partial<Parameters<typeof selectSlimeAnim>[1]> = {}) => ({ now: 1000, landUntil: 0, hitUntil: 0, result: null, ...o });
  const ground = { vx: 0, vy: 0, onGround: true };

  it('idle when standing, dash when running on the ground', () => {
    expect(selectSlimeAnim(ground, t())).toBe('idle');
    expect(selectSlimeAnim({ ...ground, vx: IDLE_SPEED - 1 }, t())).toBe('idle');
    expect(selectSlimeAnim({ ...ground, vx: -200 }, t())).toBe('dash');
  });

  it('jump while rising, fall while falling', () => {
    expect(selectSlimeAnim({ vx: 0, vy: -300, onGround: false }, t())).toBe('jump');
    expect(selectSlimeAnim({ vx: 50, vy: 200, onGround: false }, t())).toBe('fall');
  });

  it('land for LAND_MS after a land event, hit for HIT_MS after its hit event (hit wins)', () => {
    expect(selectSlimeAnim(ground, t({ landUntil: 1000 + LAND_MS / 2 }))).toBe('land');
    expect(selectSlimeAnim(ground, t({ landUntil: 999 }))).toBe('idle');
    expect(selectSlimeAnim({ vx: 0, vy: -300, onGround: false }, t({ hitUntil: 1000 + HIT_MS }))).toBe('hit');
    expect(selectSlimeAnim(ground, t({ hitUntil: 1100, landUntil: 1100 }))).toBe('hit');
  });

  it('victory / sad on the ground during the point pause and at match end', () => {
    expect(resultPose('point', 0, 0, null)).toBe('victory');
    expect(resultPose('point', 1, 0, null)).toBe('sad');
    expect(resultPose('matchEnd', 1, 0, 1)).toBe('victory');
    expect(resultPose('rally', 0, 0, null)).toBeNull();
    expect(selectSlimeAnim(ground, t({ result: 'sad' }))).toBe('sad');
    expect(selectSlimeAnim({ vx: 0, vy: -100, onGround: false }, t({ result: 'victory' }))).toBe('jump');
  });

  it('frames come from the manifest: idle ping-pongs, dash alternates, single-frame anims hold', () => {
    const idle = [0, 200, 400, 600].map((ms) => slimeFrame(sheet, 'idle', ms));
    expect(idle).toEqual([0, 1, 2, 1]);
    expect([0, 100].map((ms) => slimeFrame(sheet, 'dash', ms))).toEqual(sheet.frames.dash);
    expect(slimeFrame(sheet, 'jump', 12345)).toBe(sheet.frames.jump[0]);
    expect(slimeFrame(sheet, 'victory', 0)).toBe(sheet.frames.victory[0]);
  });
});

describe('slime sprite scaling and squash', () => {
  it('maps bodyWidth onto 2 x PLAYER_RADIUS_MM and anchors the feet at y + R', () => {
    const p = slimePlacement(sheet);
    expect(sheet.bodyWidth * p.scale).toBeCloseTo(2 * PLAYER_RADIUS_MM);
    expect(p.originX).toBeCloseTo(sheet.anchorX / sheet.frameWidth);
    expect(p.originY).toBeCloseTo(sheet.anchorY / sheet.frameHeight);
    expect(feetY(100)).toBe(100 + PLAYER_RADIUS_MM);
  });

  it('stretches subtly along the velocity, keeping area', () => {
    expect(slimeSquash({ vx: 0, vy: 0, onGround: true }, Infinity)).toEqual({ sx: 1, sy: 1 });
    const up = slimeSquash({ vx: 0, vy: -460, onGround: false }, Infinity);
    expect(up.sy).toBeGreaterThan(1);
    expect(up.sy).toBeLessThanOrEqual(1.1 + 1e-9);
    expect(up.sx * up.sy).toBeCloseTo(1);
    const run = slimeSquash({ vx: 400, vy: 0, onGround: true }, Infinity);
    expect(run.sx).toBeGreaterThan(1);
  });

  it('squashes wide right after landing and settles', () => {
    const s = slimeSquash({ vx: 0, vy: 0, onGround: true }, 0);
    expect(s.sx).toBeGreaterThan(1.1);
    expect(s.sx * s.sy).toBeCloseTo(1);
    expect(slimeSquash({ vx: 0, vy: 0, onGround: true }, LAND_MS * 3)).toEqual({ sx: 1, sy: 1 });
  });

  it('T8: every slime sheet is drawn at the same physical size: body width = 2 x PLAYER_RADIUS_MM (one shared constant)', () => {
    const sheets = Object.values(ASSETS.characters.sheets);
    expect(sheets.length).toBe(5);
    const widths = sheets.map((s) => s.bodyWidth * slimePlacement(s).scale);
    for (const w of widths) expect(w).toBeCloseTo(2 * PLAYER_RADIUS_MM, 9);
    const scales = new Set(sheets.map((s) => slimePlacement(s).scale));
    expect(scales.size).toBe(1);
    expect(PLAYER_RADIUS_MM).toBe(8);
  });

  it('land squash scales with the impact speed; the pre-launch squash is short; hits pop; idle breathes', () => {
    const g = { vx: 0, vy: 0, onGround: true };
    const soft = slimeSquash(g, { msSinceLand: 0, landSpeed: 80 });
    const hard = slimeSquash(g, { msSinceLand: 0, landSpeed: LAND_FULL_SPEED });
    expect(hard.sx).toBeGreaterThan(soft.sx);
    expect(soft.sx).toBeGreaterThan(1);
    const pre = slimeSquash(g, { msSinceLand: Infinity, msSinceSwipe: PRELAUNCH_MS / 2 });
    expect(pre.sx).toBeGreaterThan(1.05);
    expect(pre.sy).toBeLessThan(0.95);
    expect(slimeSquash(g, { msSinceLand: Infinity, msSinceSwipe: PRELAUNCH_MS + 1 })).toEqual({ sx: 1, sy: 1 });
    expect(PRELAUNCH_MS).toBeLessThanOrEqual(100);
    const pop = slimeSquash(g, { msSinceLand: Infinity, msSinceHit: HIT_MS / 2 });
    expect(pop.sx).toBeGreaterThan(1.05);
    expect(pop.sy).toBeGreaterThan(1.05);
    const b1 = slimeSquash(g, { msSinceLand: Infinity, now: BREATH_MS / 4 });
    expect(b1.sy).toBeCloseTo(1 + BREATH_AMOUNT, 6);
    expect(b1.sx * b1.sy).toBeCloseTo(1, 9);
    // in the air: stretch along the velocity, no breathing
    const air = slimeSquash({ vx: 0, vy: -400, onGround: false }, { msSinceLand: Infinity, now: BREATH_MS / 4 });
    expect(air.sy).toBeGreaterThan(1.03);
  });

  it('a faint ghost trails a fast slime only', () => {
    expect(slimeGhost(GHOST_SPEED - 1, 0)).toBeNull();
    const g = slimeGhost(PLAYER_MAX_VX, 0)!;
    expect(g.dx).toBeLessThan(0);
    expect(g.alpha).toBeLessThanOrEqual(0.35);
    expect(slimeGhost(-PLAYER_MAX_VX, 0)!.dx).toBeGreaterThan(0);
  });

  it('your slime off this screen (on a teammate phone) gets an edge marker on that side', () => {
    const view = { viewX: 78, viewY: 0, viewW: 70, viewH: 150 };
    expect(offscreenMarker(113, 124, view, 30, 120)).toBeNull();
    expect(offscreenMarker(35, 124, view, 30, 120)).toEqual({ side: -1, y: 120 });
    expect(offscreenMarker(200, 10, view, 30, 120)).toEqual({ side: 1, y: 30 });
  });

  it('team base shrinks and fades with height; visibility follows the camera', () => {
    expect(teamBasePose(0)).toEqual({ scale: 1, alpha: 1 });
    expect(teamBasePose(60).scale).toBeLessThan(1);
    const view = { viewX: 0, viewY: 0, viewW: 70, viewH: 150 };
    expect(slimeVisible(35, 120, view)).toBe(true);
    expect(slimeVisible(113, 120, view)).toBe(false); // the neighbour's slime
    expect(slimeVisible(70 + PLAYER_RADIUS_MM, 120, view)).toBe(true); // overlapping the edge
  });
});
