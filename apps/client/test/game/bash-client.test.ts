import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_TICKS, DRIVE_COOLDOWN_TICKS, MAX_SPEED, buildArena, carTick, insideLine, scaledLine, type Car, type RoundRect } from '@mobop/bash-sim';
import { BUMPER_BASH_META, bumperBashAssets } from '../../src/assets/bumper-bash/manifest.js';
import { mountBashCanvas } from '../../src/game/bash-canvas-mount.js';
import { installBashDebugHook, reportDrawnBash, setBashSceneHooks, type MobopBashDebugHook } from '../../src/game/bash-debug-hook.js';
import { BashGesture } from '../../src/game/bash-gesture.js';
import { BLEND_MS, BashPredictor, REJECT_MS } from '../../src/game/bash-prediction.js';
import {
  BASH_MM_PER_PX2X,
  BUMP_IMPULSE_MAX,
  CAR_DRAW_MARGIN_MM,
  LIGHT_PITCH_MM,
  RIM_ART_RADIUS_MM,
  RIM_CORNER_MM,
  RIM_OUT_MM,
  RIM_TILE_MM,
  carOnFloor,
  carRotation,
  chevronLayout,
  chooseCarAnim,
  countdownShown,
  dashLayout,
  fallAngle,
  floorTiles,
  impactPower,
  impactSize,
  lerpAngle,
  lightLayout,
  lightPhase,
  nextLine,
  phonesShowing,
  protectedAlpha,
  rimLayout,
  spinMirrored,
  type RimPiece,
} from '../../src/game/bash-view.js';
import { BotRng, botSwipe } from '../../src/game/local-bash-bot.js';
import { LocalBashSource, PRACTICE_BASH_ID } from '../../src/game/local-bash-source.js';
import { makeCamera } from '../../src/game/camera.js';
import type { MountDeps } from '../../src/game/phaser-mount.js';
import type { RenderCar } from '../../src/net/contract.js';

const arenaOf = (n: number) => buildArena(Array.from({ length: n }, (_, i) => ({ playerId: `p${i}`, widthMm: 70, heightMm: 150 })), { gapMm: 8 });
const four = arenaOf(4);

function car(o: Partial<RenderCar> = {}): RenderCar {
  return { playerId: 'p0', colour: 'red', slot: 0, x: 35, y: 80, vx: 0, vy: 0, angle: 0, spin: 0, state: 'drive', stateTicks: 100, lives: 2, protected: false, kos: 0, ...o };
}

describe('frame -> view: which phones draw a car', () => {
  const views = four.rects;
  it('a car well inside a phone is drawn only there', () => {
    expect(phonesShowing(views, 35, 80)).toEqual([0]);
    expect(phonesShowing(views, 78 + 35, 80)).toEqual([1]);
  });
  it('a car crossing a phone edge is drawn on both neighbours', () => {
    // in the 8 mm gap (70..78) between phone 1 and 2: both edges show part of it
    expect(phonesShowing(views, 74, 80)).toEqual([0, 1]);
    expect(phonesShowing(views, 71.5, 80)).toEqual([0, 1]);
    expect(phonesShowing(views, 148 + 3, 80)).toEqual([1, 2]);
    // on the edge of phone 2 but more than the art radius from phone 1
    expect(phonesShowing(views, 78 + 2, 80)).toEqual([1]);
  });
  it('the margin is the car art radius: far enough from the edge, the neighbour no longer draws it', () => {
    expect(phonesShowing(views, 70 - CAR_DRAW_MARGIN_MM - 0.5, 80)).toEqual([0]);
    expect(phonesShowing(views, 78 + CAR_DRAW_MARGIN_MM + 0.5, 80)).toEqual([1]);
  });
  it('respawning and out cars are not on the floor', () => {
    expect(carOnFloor(car())).toBe(true);
    expect(carOnFloor(car({ state: 'falling' }))).toBe(true);
    expect(carOnFloor(car({ state: 'respawning' }))).toBe(false);
    expect(carOnFloor(car({ state: 'out' }))).toBe(false);
  });
});

/** Total covered length of the cropped straight tiles along one side, and that every tile is on the world grid. */
function straightCoverage(pieces: RimPiece[], key: RimPiece['key']): { len: number; onGrid: boolean; min: number; max: number } {
  const S = BASH_MM_PER_PX2X;
  let len = 0;
  let onGrid = true;
  let min = Infinity;
  let max = -Infinity;
  const horiz = key === 'rimTop' || key === 'rimBottom';
  for (const p of pieces.filter((q) => q.key === key)) {
    const start = horiz ? p.x : p.y;
    const k = start / RIM_TILE_MM;
    if (Math.abs(k - Math.round(k)) > 1e-6) onGrid = false;
    const from = start + (p.crop ? (horiz ? p.crop.x : p.crop.y) * S : 0);
    const l = p.crop ? (horiz ? p.crop.w : p.crop.h) * S : RIM_TILE_MM;
    len += l;
    min = Math.min(min, from);
    max = Math.max(max, from + l);
  }
  return { len, onGrid, min, max };
}

describe('rim assembly', () => {
  for (const n of [1, 2, 3, 4]) {
    it(`${n} phone(s): four corners, straights tiled by world position and cropped at the corners`, () => {
      const a = arenaOf(n);
      const l = a.line;
      const all = rimLayout(l);
      expect(all.filter((p) => p.key.startsWith('corner')).map((p) => p.key).sort()).toEqual(['cornerBl', 'cornerBr', 'cornerTl', 'cornerTr']);
      const tl = all.find((p) => p.key === 'cornerTl')!;
      expect(tl.x).toBeCloseTo(l.x0 - RIM_OUT_MM, 6);
      expect(tl.y).toBeCloseTo(l.y0 - RIM_OUT_MM, 6);
      const br = all.find((p) => p.key === 'cornerBr')!;
      expect(br.x + RIM_CORNER_MM).toBeCloseTo(l.x1 + RIM_OUT_MM, 6);
      expect(br.y + RIM_CORNER_MM).toBeCloseTo(l.y1 + RIM_OUT_MM, 6);
      for (const key of ['rimTop', 'rimBottom'] as const) {
        const c = straightCoverage(all, key);
        expect(c.onGrid).toBe(true);
        expect(c.len).toBeCloseTo(l.x1 - l.x0 - 2 * RIM_ART_RADIUS_MM, 6);
        expect(c.min).toBeCloseTo(l.x0 + RIM_ART_RADIUS_MM, 6);
        expect(c.max).toBeCloseTo(l.x1 - RIM_ART_RADIUS_MM, 6);
      }
      for (const key of ['rimLeft', 'rimRight'] as const) {
        const c = straightCoverage(all, key);
        expect(c.onGrid).toBe(true);
        expect(c.len).toBeCloseTo(l.y1 - l.y0 - 2 * RIM_ART_RADIUS_MM, 6);
      }
    });
  }

  it('per phone only the pieces in its view; neighbouring phones use the same world tiles (seamless)', () => {
    const l = four.line;
    const p1 = rimLayout(l, four.rects[1]!, 0);
    const p2 = rimLayout(l, four.rects[2]!, 0);
    expect(p1.some((p) => p.key.startsWith('corner'))).toBe(false);
    expect(p1.some((p) => p.key === 'rimLeft' || p.key === 'rimRight')).toBe(false);
    const tops1 = p1.filter((p) => p.key === 'rimTop').map((p) => p.x);
    const tops2 = p2.filter((p) => p.key === 'rimTop').map((p) => p.x);
    // both phones draw tiles of the same world grid, each reaching past its own edges (no seam, no hole)
    for (const x of [...tops1, ...tops2]) expect(Math.abs(x / RIM_TILE_MM - Math.round(x / RIM_TILE_MM))).toBeLessThan(1e-6);
    expect(Math.min(...tops1)).toBeLessThanOrEqual(78);
    expect(Math.max(...tops1) + RIM_TILE_MM).toBeGreaterThanOrEqual(148);
    expect(Math.min(...tops2)).toBeLessThanOrEqual(156);
    const left = rimLayout(l, four.rects[0]!, 0);
    expect(left.filter((p) => p.key === 'cornerTl' || p.key === 'cornerBl')).toHaveLength(2);
    expect(left.some((p) => p.key === 'rimRight')).toBe(false);
  });

  it('a shrunk line (overtime) moves every piece to the new rect', () => {
    const l = scaledLine(four.line, 0.6);
    const pieces = rimLayout(l);
    const tl = pieces.find((p) => p.key === 'cornerTl')!;
    expect(tl.x).toBeCloseTo(l.x0 - RIM_OUT_MM, 6);
    expect(straightCoverage(pieces, 'rimTop').len).toBeCloseTo(l.x1 - l.x0 - 2 * RIM_ART_RADIUS_MM, 6);
    expect(straightCoverage(pieces, 'rimLeft').len).toBeCloseTo(l.y1 - l.y0 - 2 * RIM_ART_RADIUS_MM, 6);
    // the dashed next line sits inside, chevrons point inward
    const next = nextLine(l)!;
    expect(next.x0).toBeGreaterThan(l.x0);
    for (const d of dashLayout(next)) expect(insideLine(l, d.x, d.y)).toBe(true);
    const ch = chevronLayout(l, four.rects);
    expect(ch.some((c) => c.rotation === Math.PI / 2 && c.x > l.x1 - 10)).toBe(true);
    expect(ch.some((c) => c.rotation === -Math.PI / 2 && c.x < l.x0 + 10)).toBe(true);
  });

  it('crops are in file px of the @2x art', () => {
    const l: RoundRect = { ...four.line, x0: 10.5 };
    const first = rimLayout(l).filter((p) => p.key === 'rimTop').sort((a, b) => a.x - b.x)[0]!;
    expect(first.crop).not.toBeNull();
    expect(first.crop!.h).toBe(bumperBashAssets.rimTop.height);
    expect(first.crop!.x + first.crop!.w).toBeCloseTo(bumperBashAssets.rimTop.width, 6);
  });

  it('lights: on the lip every ~14 mm by world position, alternating parity, 4 fps, all on in the countdown', () => {
    const lights = lightLayout(four.line);
    const top = lights.filter((s) => Math.abs(s.y - (four.line.y0 - 1.6)) < 0.1).sort((a, b) => a.x - b.x);
    expect(top.length).toBeGreaterThan(10);
    for (let i = 1; i < top.length; i++) {
      expect(top[i]!.x - top[i - 1]!.x).toBeCloseTo(LIGHT_PITCH_MM, 6);
      expect(top[i]!.parity).not.toBe(top[i - 1]!.parity);
    }
    expect(lightPhase(0, false)).toBe(0);
    expect(lightPhase(260, false)).toBe(1);
    expect(lightPhase(510, false)).toBe(0);
    expect(lightPhase(260, true)).toBe('all');
  });

  it('floor tiles: the world grid over the view, inside the line bbox', () => {
    const t = floorTiles(four.line, { x: 78, y: 0, w: 70, h: 150 });
    expect(t.length).toBeGreaterThan(0);
    for (const p of t) {
      expect(Math.abs(p.x / 28 - Math.round(p.x / 28))).toBeLessThan(1e-3);
      expect(p.x + 28).toBeGreaterThan(78);
      expect(p.x).toBeLessThan(148);
    }
  });
});

describe('car animation', () => {
  it('by state and motion', () => {
    expect(chooseCarAnim(car(), 0)).toBe('idle');
    expect(chooseCarAnim(car({ vx: 100 }), 0)).toBe('drive');
    expect(chooseCarAnim(car({ vx: 0.71 * MAX_SPEED }), 0)).toBe('fast');
    expect(chooseCarAnim(car({ vx: 0.69 * MAX_SPEED }), 0)).toBe('drive');
    expect(chooseCarAnim(car({ vx: 100, spin: 6 }), 0)).toBe('spin');
    expect(chooseCarAnim(car({ vx: 100, spin: -6 }), 0)).toBe('spin');
    expect(chooseCarAnim(car({ state: 'falling' }), 0)).toBe('fall');
    expect(chooseCarAnim(car({ state: 'respawning' }), 0)).toBeNull();
    expect(chooseCarAnim(car({ state: 'out' }), 0)).toBeNull();
    expect(chooseCarAnim(car(), 0, undefined, true)).toBe('victory');
  });
  it('one-shots: accelerate after a drive, impact / knockback after a bump, respawn first', () => {
    const t = { accelerateUntil: 500, impactUntil: 0, knockbackUntil: 0, respawnUntil: 0 };
    expect(chooseCarAnim(car({ vx: 50 }), 100, t)).toBe('accelerate');
    expect(chooseCarAnim(car({ vx: 50 }), 600, t)).toBe('drive');
    expect(chooseCarAnim(car({ vx: 50 }), 100, { ...t, impactUntil: 400 })).toBe('impact');
    expect(chooseCarAnim(car({ vx: 50 }), 100, { ...t, impactUntil: 400, knockbackUntil: 400 })).toBe('knockback');
    expect(chooseCarAnim(car({ vx: 50 }), 100, { ...t, respawnUntil: 400, knockbackUntil: 400 })).toBe('respawn');
    // falling wins over everything
    expect(chooseCarAnim(car({ state: 'falling' }), 100, { ...t, respawnUntil: 400 })).toBe('fall');
  });
  it('spin mirrors for counter-clockwise only', () => {
    expect(spinMirrored('spin', 6)).toBe(false);
    expect(spinMirrored('spin', -6)).toBe(true);
    expect(spinMirrored('drive', -6)).toBe(false);
  });
  it('fall rotation: +x along the outward normal of the line', () => {
    const l = four.line;
    const cy = (l.y0 + l.y1) / 2;
    expect(fallAngle(l, l.x0 - 2, cy)).toBeCloseTo(Math.PI, 6);
    expect(fallAngle(l, l.x1 + 2, cy)).toBeCloseTo(0, 6);
    expect(fallAngle(l, 150, l.y0 - 2)).toBeCloseTo(-Math.PI / 2, 6);
    expect(fallAngle(l, 150, l.y1 + 2)).toBeCloseTo(Math.PI / 2, 6);
    // past a rounded corner: diagonal
    expect(fallAngle(l, l.x1 + 3, l.y1 + 3)).toBeCloseTo(Math.PI / 4, 6);
    expect(carRotation(car({ state: 'falling', x: l.x0 - 2, y: cy, angle: 1 }), l)).toBeCloseTo(Math.PI, 6);
    expect(carRotation(car({ angle: 1.25 }), l)).toBe(1.25);
  });
  it('spawn protection blinks only in its last 0.5 s', () => {
    expect(protectedAlpha(car({ protected: true, stateTicks: 10 }), 0, 90)).toBe(1);
    const a = [0, 70].map((t) => protectedAlpha(car({ protected: true, stateTicks: 70 }), t, 90));
    expect(a).toEqual([1, 0.45]);
    expect(protectedAlpha(car({ protected: false, stateTicks: 80 }), 70, 90)).toBe(1);
  });
  it('the atlas cell and animation rows match the art notes', () => {
    expect(BUMPER_BASH_META.car.cell.width).toBe(156);
    expect(bumperBashAssets.atlasRed.width / 312).toBe(8);
    expect(BUMPER_BASH_META.car.anims.victory.atlasFrames[0]).toBe(72);
    // 14 mm car = 78 px at 1x
    expect(78 * 2 * BASH_MM_PER_PX2X).toBeCloseTo(14, 3);
  });
  it('angle interpolation takes the short way round', () => {
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(3 + (2 * Math.PI - 6) / 2, 6);
    expect(lerpAngle(0, 1, 0.5)).toBeCloseTo(0.5, 6);
  });
});

describe('impact FX size from the impulse', () => {
  it('small < 35%, medium 35–75%, big > 75% of the max', () => {
    expect(impactSize(0)).toBe('small');
    expect(impactSize(0.34 * BUMP_IMPULSE_MAX)).toBe('small');
    expect(impactSize(0.35 * BUMP_IMPULSE_MAX)).toBe('medium');
    expect(impactSize(0.75 * BUMP_IMPULSE_MAX)).toBe('medium');
    expect(impactSize(0.76 * BUMP_IMPULSE_MAX)).toBe('big');
    expect(impactSize(Number.NaN)).toBe('small');
    expect(impactPower(2 * BUMP_IMPULSE_MAX)).toBe(1);
  });
  it('countdown 3/2/1/GO', () => {
    const f = (phase: 'countdown' | 'battle', phaseTicks: number) => countdownShown({ phase, phaseTicks, paused: false });
    expect(f('countdown', 0)).toBe(3);
    expect(f('countdown', 61)).toBe(2);
    expect(f('countdown', COUNTDOWN_TICKS - 1)).toBe(1);
    expect(f('battle', 5)).toBe('go');
    expect(f('battle', 100)).toBeNull();
  });
});

describe('local prediction of this phone car', () => {
  it('a swipe moves the predicted car at once (applyDrive), then it is advanced per tick', () => {
    const p = new BashPredictor();
    const auth = car();
    p.apply(0, auth);
    expect(p.input(400, 0, 0, auth)).toBe(true);
    const d = p.apply(17, auth);
    expect(d.predicted).toBe(true);
    expect(d.vx).toBeGreaterThan(50);
    expect(d.x).toBeGreaterThan(auth.x);
  });
  it('after the server confirms, it blends to the server car over BLEND_MS', () => {
    const p = new BashPredictor();
    const auth = car();
    p.apply(0, auth);
    p.input(400, 0, 0, auth);
    p.apply(50, auth);
    p.confirm(50);
    const mid = p.apply(50 + BLEND_MS / 2, auth);
    expect(mid.predicted).toBe(true);
    expect(mid.x).toBeGreaterThan(auth.x);
    const end = p.apply(50 + BLEND_MS + 1, auth);
    expect(end.predicted).toBe(false);
    expect(end.x).toBe(auth.x);
  });
  it('no confirmation: blends back after REJECT_MS', () => {
    const p = new BashPredictor();
    const auth = car();
    p.apply(0, auth);
    p.input(400, 0, 0, auth);
    expect(p.apply(REJECT_MS - 10, auth).predicted).toBe(true);
    p.apply(REJECT_MS + 1, auth);
    expect(p.apply(REJECT_MS + BLEND_MS + 5, auth).predicted).toBe(false);
  });
  it('never decides knockouts or collisions: falling drops the prediction, a bump hands it back', () => {
    const p = new BashPredictor();
    p.apply(0, car());
    p.input(400, 0, 0, car());
    const d = p.apply(20, car({ state: 'falling', x: 1 }));
    expect(d.predicted).toBe(false);
    expect(d.x).toBe(1);
    expect(p.input(400, 0, 30, car({ state: 'falling' }))).toBe(false);
    const q = new BashPredictor();
    q.apply(0, car());
    q.input(400, 0, 0, car());
    q.interrupt(20);
    expect(q.apply(20 + BLEND_MS + 1, car()).predicted).toBe(false);
  });
  it('honours the sim swipe cooldown', () => {
    const p = new BashPredictor();
    p.apply(0, car());
    expect(p.input(400, 0, 0, car())).toBe(true);
    expect(p.input(400, 0, 1, car())).toBe(false);
    p.apply(((DRIVE_COOLDOWN_TICKS + 1) * 1000) / 60, car());
    expect(p.input(400, 0, 100, car())).toBe(true);
  });
  it('the prediction matches the sim rule (carTick of applyDrive)', () => {
    const p = new BashPredictor();
    const auth = car();
    p.apply(0, auth);
    p.input(300, -300, 0, auth);
    const d = p.apply(1000 / 60 + 0.01, auth);
    // one tick of a lone car from the applied impulse
    const imp = Math.hypot(d.vx, d.vy);
    expect(imp).toBeGreaterThan(0);
    const ref: Car = { ...(auth as unknown as Car), vx: d.vx, vy: d.vy };
    expect(carTick(ref).vx).toBeLessThan(d.vx);
  });
});

describe('gesture -> drive', () => {
  const cam = makeCamera({ x: 0, y: 0, w: 70, h: 150 }, 390, 844);
  const px = cam.scale; // canvas px per mm
  it('a tap sends nothing', () => {
    const g = new BashGesture();
    g.down(1, { x: 100, y: 400, t: 0 });
    expect(g.up(1, { x: 101, y: 401, t: 80 }, cam)).toBeNull();
  });
  it('a swipe sends one drive with the average finger velocity in world mm/s', () => {
    const g = new BashGesture();
    g.down(1, { x: 100, y: 400, t: 0 });
    expect(g.move(1, { x: 100 + 10 * px, y: 400, t: 50 }, cam)).toBeNull();
    const d = g.up(1, { x: 100 + 20 * px, y: 400, t: 100 }, cam)!;
    expect(d.vx).toBeCloseTo(200, 0);
    expect(d.vy).toBeCloseTo(0, 6);
  });
  it('sent early at 30 mm of travel, then nothing more for that touch', () => {
    const g = new BashGesture();
    g.down(1, { x: 0, y: 400, t: 0 });
    const d = g.move(1, { x: 31 * px, y: 400 - 31 * px, t: 60 }, cam);
    expect(d).not.toBeNull();
    expect(d!.vy).toBeLessThan(0);
    expect(g.move(1, { x: 40 * px, y: 400, t: 80 }, cam)).toBeNull();
    expect(g.up(1, { x: 45 * px, y: 400, t: 90 }, cam)).toBeNull();
  });
  it('sent early 150 ms after it became a swipe (slow drags still steer)', () => {
    const g = new BashGesture();
    g.down(2, { x: 0, y: 400, t: 0 });
    expect(g.move(2, { x: 5 * px, y: 400, t: 40 }, cam)).toBeNull();
    expect(g.move(2, { x: 8 * px, y: 400, t: 191 }, cam)).not.toBeNull();
  });
  it('two fingers are independent', () => {
    const g = new BashGesture();
    g.down(1, { x: 0, y: 400, t: 0 });
    g.down(2, { x: 200, y: 400, t: 0 });
    expect(g.up(1, { x: 10 * px, y: 400, t: 60 }, cam)).not.toBeNull();
    expect(g.up(2, { x: 200, y: 400 + 10 * px, t: 60 }, cam)!.vy).toBeGreaterThan(0);
  });
});

describe('practice source (?practice=bash)', () => {
  afterEach(() => vi.useRealTimers());
  it('one phone, you + bots, the countdown then battle; bots drive toward you', () => {
    const s = new LocalBashSource({ widthMm: 70, heightMm: 150, bots: 3, seed: 3 });
    expect(s.arena().rects).toHaveLength(1);
    expect(s.localSlot()).toBe(0);
    const f0 = s.sample(0);
    expect(f0.cars.map((c) => c.colour)).toEqual(['red', 'blue', 'green', 'orange']);
    expect(f0.phase).toBe('countdown');
    for (let i = 0; i < COUNTDOWN_TICKS + 120; i++) s.advance();
    expect(s.simState().phase).toBe('battle');
    const ev = s.drainEvents().map((e) => e.event);
    expect(ev.some((e) => e.type === 'go')).toBe(true);
    expect(ev.some((e) => e.type === 'drive' && e.playerId !== PRACTICE_BASH_ID)).toBe(true);
  });
  it('your swipe reaches the sim; sample() interpolates and is null-safe for the scene', () => {
    const s = new LocalBashSource({ widthMm: 70, heightMm: 150, bots: 1 });
    for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) s.advance();
    s.drainEvents();
    s.drive(0, -400);
    s.advance();
    expect(s.drainEvents().some((e) => e.event.type === 'drive' && e.event.playerId === PRACTICE_BASH_ID)).toBe(true);
    s.drive(Number.NaN, 0);
    s.advance();
    const f = s.sample(1000);
    expect(f.cars).toHaveLength(2);
  });
  it('practice start spots never overlap on one phone (2..4 cars), all inside the line', () => {
    for (const bots of [1, 2, 3]) {
      const st = new LocalBashSource({ widthMm: 70, heightMm: 150, bots }).simState();
      for (const c of st.cars) expect(insideLine(st.line, c.x, c.y)).toBe(true);
      for (let i = 0; i < st.cars.length; i++)
        for (let j = i + 1; j < st.cars.length; j++) expect(Math.hypot(st.cars[i]!.x - st.cars[j]!.x, st.cars[i]!.y - st.cars[j]!.y)).toBeGreaterThan(20);
    }
  });
  it('restart: a fresh match', () => {
    const s = new LocalBashSource({ widthMm: 70, heightMm: 150, bots: 2 });
    for (let i = 0; i < 300; i++) s.advance();
    s.restart();
    expect(s.simState().tick).toBe(0);
    expect(s.drainEvents()).toEqual([]);
  });
  it('bot brakes near the rim: swipes back toward the middle', () => {
    const s = new LocalBashSource({ widthMm: 70, heightMm: 150, bots: 1 });
    for (let i = 0; i < COUNTDOWN_TICKS + 1; i++) s.advance();
    const st = s.simState();
    const bot = { ...st.cars[1]!, x: st.line.x0 + 3, y: (st.line.y0 + st.line.y1) / 2 };
    const v = botSwipe(st, bot, new BotRng(1))!;
    expect(v.vx).toBeGreaterThan(0);
    // in the open it aims at the nearest car (the player)
    const me = st.cars[0]!;
    const free = { ...st.cars[1]!, x: me.x, y: me.y + 30 };
    expect(botSwipe(st, free, new BotRng(1))!.vy).toBeLessThan(0);
  });
});

describe('unmount cleanup and the debug hook', () => {
  function fakeDeps() {
    const inner = { className: '', style: { width: '', height: '' }, removed: false, remove() {
      this.removed = true;
    } };
    const observer = { observed: 0, disconnected: false, observe() {
      this.observed++;
    }, disconnect() {
      this.disconnected = true;
    } };
    const deps: MountDeps = { createElement: () => inner, createObserver: () => observer, devicePixelRatio: 2 };
    const host = { style: { setProperty: vi.fn() }, appended: [] as unknown[], appendChild(el: never) {
      this.appended.push(el);
    }, getBoundingClientRect: () => ({ width: 390, height: 844 }) };
    return { inner, observer, deps, host };
  }
  it('mount then unmount destroys the game, detaches hooks and leaves no timers', () => {
    vi.useFakeTimers();
    const { inner, observer, deps, host } = fakeDeps();
    const source = new LocalBashSource({ widthMm: 70, heightMm: 150 });
    const game = { destroyed: null as boolean | null, destroy(r: boolean) {
      this.destroyed = r;
    }, scale: { refresh: vi.fn() } };
    const onFrame = vi.fn();
    const onEvent = vi.fn();
    const hookHost: { __mobopBash?: MobopBashDebugHook } = {};
    const uninstall = installBashDebugHook(source, hookHost);
    const sceneDrive = vi.fn();
    let sceneCb: Parameters<Parameters<typeof mountBashCanvas>[2]>[1] | null = null;
    const dispose = mountBashCanvas(host, { source, onEvent, onFrame }, (_inner, cb) => {
      sceneCb = cb;
      setBashSceneHooks({ drive: sceneDrive, frame: () => null });
      reportDrawnBash({ cars: [{ playerId: 'a', x: 1, y: 2, angle: 0, visible: true }] });
      return game;
    }, deps);
    expect(inner.style.width).toBe('780px');
    expect(hookHost.__mobopBash?.drawn()).toEqual({ cars: [{ playerId: 'a', x: 1, y: 2, angle: 0, visible: true }] });
    hookHost.__mobopBash!.drive(100, 0);
    expect(sceneDrive).toHaveBeenCalledWith(100, 0);
    expect(hookHost.__mobopBash!.localSlot()).toBe(0);
    expect(hookHost.__mobopBash!.localPlayerId()).toBe(PRACTICE_BASH_ID);
    expect(hookHost.__mobopBash!.arena()?.rects).toHaveLength(1);
    dispose();
    expect(game.destroyed).toBe(true);
    expect(observer.disconnected).toBe(true);
    expect(inner.removed).toBe(true);
    sceneCb!.onFrame(null);
    sceneCb!.onEvent({ tick: 1, event: { type: 'go' } });
    expect(onEvent).not.toHaveBeenCalled();
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(hookHost.__mobopBash?.drawn()).toBeNull();
    // without a scene, drive goes straight to the source
    const spy = vi.spyOn(source, 'drive');
    hookHost.__mobopBash!.drive(5, 6);
    expect(spy).toHaveBeenCalledWith(5, 6);
    expect(vi.getTimerCount()).toBe(0);
    dispose();
    uninstall();
    expect(hookHost.__mobopBash).toBeUndefined();
  });
});
