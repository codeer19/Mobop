import { describe, expect, it } from 'vitest';
import {
  AIR_BOOSTS,
  COUNTDOWN_TICKS,
  PLAYER_RADIUS_MM,
  SWIPE_COOLDOWN_TICKS,
  TICK_HZ,
  buildCourt,
  createMatch,
  slimeXRange,
  step,
  type Intent,
  type SimState,
} from '@mobop/sim';
import type { RenderPlayer } from '../../src/net/contract.js';
import { renderPlayer } from '../../src/game/local-source.js';
import { CORRECT_MS, SNAP_MM, SlimePredictor, acceptsInput, applyLocalInput, integrateSlime, type PredictedSlime } from '../../src/game/slime-prediction.js';

const court = buildCourt([
  { playerId: 'me', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'them', team: 1, widthMm: 70, heightMm: 150 },
]);
const rect = court.rects[0]!;
const TICK_MS = 1000 / TICK_HZ;
const GROUND_Y = court.floorY - PLAYER_RADIUS_MM;

function standing(o: Partial<RenderPlayer> = {}): RenderPlayer {
  return { id: 'me', team: 0, x: rect.x + rect.w / 2, y: GROUND_Y, vx: 0, vy: 0, onGround: true, facing: 1, swinging: false, ...o };
}

function body(o: Partial<PredictedSlime> = {}): PredictedSlime {
  return { x: 35, y: GROUND_Y, vx: 0, vy: 0, onGround: true, facing: 1, airBoostsLeft: AIR_BOOSTS, ...o };
}

/** Real sim in rally with the ball held far away (serve hold), so the slimes move freely. */
function rallyState(): SimState {
  let s = createMatch(court, { seed: 4 });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  return { ...s, serveHoldTicks: 1_000_000, ball: { x: court.rects[1]!.x + 35, y: -500, vx: 0, vy: 0 } };
}

/** Runs the real sim and the local predictor side by side with the same swipes; returns the max error (mm). */
function compare(swipes: Record<number, [number, number]>, ticks: number): number {
  let s = rallyState();
  const p = body({ x: s.players[0]!.x });
  const h = 1 / TICK_HZ / 10;
  let maxErr = 0;
  for (let t = 0; t < ticks; t++) {
    const sw = swipes[t];
    const intents: Intent[] = sw ? [{ kind: 'flick', playerId: 'me', touchX: 0, touchY: 0, vx: sw[0], vy: sw[1], renderTick: s.tick }] : [];
    s = step(s, intents).state;
    if (sw) applyLocalInput(p, { vx: sw[0], vy: sw[1] });
    for (let k = 0; k < 10; k++) integrateSlime(court, rect, p, h);
    const q = s.players[0]!;
    maxErr = Math.max(maxErr, Math.hypot(p.x - q.x, p.y - q.y));
    expect(p.onGround).toBe(q.onGround);
  }
  return maxErr;
}

describe('local slime rules are the sim rules (shared code)', () => {
  it('a swipe adds the sim impulse (applySwipe) to the predicted body', () => {
    const p = body();
    expect(applyLocalInput(p, { vx: -300, vy: 0 })).toBe(true);
    expect(p.vx).toBeLessThan(0);
    expect(p.vy).toBe(0);
    expect(p.facing).toBe(-1);
    const v1 = p.vx;
    applyLocalInput(p, { vx: -300, vy: 0 });
    expect(p.vx).toBeLessThan(v1); // impulses add up
    expect(applyLocalInput(body(), { vx: 0, vy: 0 })).toBe(false);
    expect(applyLocalInput(body(), { vx: NaN, vy: 1 })).toBe(false);
  });

  it('matches the sim slime trajectory for a jump, an air steer, a dive, a glide and air boosts (within 1 mm)', () => {
    const cases = [
      compare({ 0: [400, -1200] }, 80),
      compare({ 0: [0, -1000], 12: [800, 0], 24: [0, 900] }, 90),
      compare({ 0: [600, 0], 10: [600, 0] }, 90),
      compare({ 0: [0, -1000], 15: [0, -1000], 30: [0, -1000] }, 120), // second boost refused in both
    ];
    // same code; only the substep length differs (the sim picks it per tick), so sub-mm differences remain
    for (const e of cases) expect(e).toBeLessThan(1);
  });

  it('accepts input only in rally and point phases, unpaused', () => {
    expect(acceptsInput('rally', false)).toBe(true);
    expect(acceptsInput('point', false)).toBe(true);
    expect(acceptsInput('countdown', false)).toBe(false);
    expect(acceptsInput('matchEnd', false)).toBe(false);
    expect(acceptsInput('rally', true)).toBe(false);
  });
});

describe('SlimePredictor blending', () => {
  it('moves the drawn slime immediately on a swipe, before the server shows anything', () => {
    const pr = new SlimePredictor(court, rect);
    const s0 = standing();
    pr.update(0, s0, 100);
    // a 200 mm/s swipe (impulse ~300 mm/s): it does not reach the net wall within 50 ms on this 1v1 court
    expect(pr.input({ vx: 200, vy: 0 }, 0, 'rally', false)).toBe(true);
    const d = pr.update(50, s0, 103);
    expect(d.x).toBeGreaterThan(s0.x + 5);
    expect(d.vx).toBeGreaterThan(0);
    expect(d.y).toBe(GROUND_Y);
  });

  it('follows a delayed server echo of the same push without snapping, and ends where the server ends', () => {
    // Real sim as the server; the client shows it 6 ticks (100 ms) late and the input reaches it 6 ticks later.
    let s = rallyState();
    const history: SimState[] = [s];
    const pr = new SlimePredictor(court, rect);
    const DELAY = 6;
    const LAT = 6;
    let t = 0;
    let sent: Intent | null = null;
    let ackTick: number | null = null;
    let maxJump = 0;
    let prev: number | null = null;
    for (let i = 0; i < 150; i++) {
      const shownTick = Math.max(0, history.length - 1 - DELAY);
      const shown = history[shownTick]!;
      const server = renderPlayer(shown.players[0]!, shown.tick);
      if (i === 20) {
        pr.input({ vx: 900, vy: 0 }, t, 'rally', false);
        sent = { kind: 'flick', playerId: 'me', touchX: 0, touchY: 0, vx: 900, vy: 0, renderTick: shown.tick };
      }
      const d = pr.update(t, server, shown.tick);
      if (prev !== null) maxJump = Math.max(maxJump, Math.abs(d.x - prev));
      prev = d.x;
      // server tick
      const intents = sent && i === 20 + LAT ? [sent] : [];
      const r = step(s, intents);
      s = r.state;
      history.push(s);
      if (r.events.some((e) => e.type === 'dash')) ackTick = s.tick;
      if (ackTick !== null && i === 20 + LAT) pr.ack(ackTick); // event arrives with the snapshot stream
      t += TICK_MS;
    }
    const shownEnd = history[history.length - 1 - DELAY]!;
    const final = renderPlayer(shownEnd.players[0]!, shownEnd.tick);
    const end = pr.update(t, final, shownEnd.tick);
    // a smooth path: no frame moves more than a max-speed frame (420 mm/s = 7 mm per tick) plus a little correction
    expect(maxJump).toBeLessThan(SNAP_MM / 2);
    expect(Math.abs(end.x - final.x)).toBeLessThan(0.5);
  });

  it('blends a small error over ~CORRECT_MS and snaps a large one', () => {
    const pr = new SlimePredictor(court, rect);
    const s0 = standing();
    pr.update(0, s0, 0);
    const moved = standing({ x: s0.x + 10, vx: 1 }); // pushed 10 mm (moving, so no fold-in)
    let d = pr.update(TICK_MS, moved, 1);
    expect(d.x).toBeLessThan(s0.x + 2);
    for (let t = 2 * TICK_MS; t <= CORRECT_MS + TICK_MS; t += TICK_MS) d = pr.update(t, moved, t / TICK_MS);
    const left = moved.x - d.x;
    expect(left).toBeGreaterThan(2);
    expect(left).toBeLessThan(10 * Math.exp(-0.8));
    const far = standing({ x: rect.x + PLAYER_RADIUS_MM }); // > SNAP_MM from the drawn slime (~43 mm)
    d = pr.update(CORRECT_MS + 3 * TICK_MS, far, 20);
    expect(d.x).toBeCloseTo(far.x);
  });

  it('ignores input outside a rally / point and within the ~70 ms cooldown; swipes 80 ms apart all apply', () => {
    const pr = new SlimePredictor(court, rect);
    pr.update(0, standing(), 0);
    const cd = SWIPE_COOLDOWN_TICKS * TICK_MS;
    expect(pr.input({ vx: 900, vy: 0 }, 0, 'countdown', false)).toBe(false);
    expect(pr.input({ vx: 900, vy: 0 }, 0, 'rally', false)).toBe(true);
    expect(pr.input({ vx: -900, vy: 0 }, cd - 5, 'rally', false)).toBe(false);
    expect(pr.input({ vx: -900, vy: 0 }, 80, 'rally', false)).toBe(true);
    expect(pr.input({ vx: 900, vy: 0 }, 160, 'rally', false)).toBe(true);
    expect(pr.input({ vx: 900, vy: -900 }, 240, 'rally', false)).toBe(true);
  });

  it('stays on its team side: it can glide onto a teammate phone but never past the net', () => {
    const c4 = buildCourt([
      { playerId: 'me', team: 0, widthMm: 70, heightMm: 150 },
      { playerId: 'mate', team: 0, widthMm: 70, heightMm: 150 },
      { playerId: 'x', team: 1, widthMm: 70, heightMm: 150 },
      { playerId: 'y', team: 1, widthMm: 70, heightMm: 150 },
    ]);
    const r0 = c4.rects[0]!;
    const pr = new SlimePredictor(c4, r0);
    const at = { ...standing(), x: r0.x + r0.w / 2 };
    pr.update(0, at, 0);
    let d = pr.update(0, at, 0);
    let maxX = 0;
    for (let t = 0; t < 1500; t += TICK_MS) {
      if (Math.round(t / TICK_MS) % 6 === 0) pr.input({ vx: 1000, vy: 0 }, t, 'rally', false);
      d = pr.update(t, at, 0);
      maxX = Math.max(maxX, d.x);
    }
    expect(maxX).toBeGreaterThan(c4.rects[1]!.x + PLAYER_RADIUS_MM);
    expect(maxX).toBeLessThanOrEqual(slimeXRange(c4, 0).hi + 1e-9);
  });
});
