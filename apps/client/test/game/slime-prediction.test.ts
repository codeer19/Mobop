import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, PLAYER_RADIUS_MM, TICK_HZ, buildCourt, createMatch, dashSpeed, step, swipePower, type Intent, type SimState } from '@mobop/sim';
import type { RenderPlayer } from '../../src/net/contract.js';
import { renderPlayer } from '../../src/game/local-source.js';
import { CORRECT_MS, SNAP_MM, SlimePredictor, acceptsInput, applyLocalInput, integrateSlime, type PredictedSlime } from '../../src/game/slime-prediction.js';

const court = buildCourt([
  { playerId: 'me', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'them', team: 1, widthMm: 70, heightMm: 150 },
]);
const rect = court.rects[0]!;
const TICK_MS = 1000 / TICK_HZ;

function standing(o: Partial<RenderPlayer> = {}): RenderPlayer {
  return { id: 'me', team: 0, x: rect.x + rect.w / 2, y: court.floorY - PLAYER_RADIUS_MM, vx: 0, vy: 0, onGround: true, facing: 1, swinging: false, ...o };
}

/** Real sim in rally with the ball held far away (serve hold), so the slimes move freely. */
function rallyState(): SimState {
  let s = createMatch(court, { seed: 4 });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  return { ...s, serveHoldTicks: 1_000_000, ball: { x: court.rects[1]!.x + 35, y: 20, vx: 0, vy: 0 } };
}

describe('local slime rules mirror the sim', () => {
  it('a swipe sets the dash velocity from swipePower / dashSpeed; a tap hops only from the ground', () => {
    const p: PredictedSlime = { x: 35, y: 120, vx: 0, vy: 0, onGround: true, facing: 1 };
    applyLocalInput(court, p, { kind: 'flick', vx: -900, vy: 0 });
    expect(p.vx).toBeCloseTo(-dashSpeed(swipePower(900)));
    expect(p.facing).toBe(-1);
    const q: PredictedSlime = { x: 35, y: 120, vx: 0, vy: 0, onGround: true, facing: 1 };
    expect(applyLocalInput(court, q, { kind: 'tap' }).expectsAck).toBe(true);
    expect(q.vy).toBeLessThan(0);
    expect(applyLocalInput(court, q, { kind: 'tap' }).expectsAck).toBe(false); // in the air: swing only
    expect(applyLocalInput(court, q, { kind: 'flick', vx: 0, vy: 0 }).applied).toBe(false);
  });

  it('matches the sim slime trajectory for a jump (within 0.5 mm over a whole arc)', () => {
    let s = rallyState();
    const intent: Intent = { kind: 'flick', playerId: 'me', touchX: 0, touchY: 0, vx: 400, vy: -1200, renderTick: s.tick };
    s = step(s, [intent]).state;
    const sim0 = s.players[0]!;
    // local: start from the pre-step body, apply, integrate one tick
    const p: PredictedSlime = { x: rect.x + rect.w / 2, y: court.floorY - PLAYER_RADIUS_MM, vx: 0, vy: 0, onGround: true, facing: 1 };
    applyLocalInput(court, p, { kind: 'flick', vx: 400, vy: -1200 });
    const h = 1 / TICK_HZ / 10;
    const tick = () => {
      for (let k = 0; k < 10; k++) integrateSlime(court, rect, p, h);
    };
    tick();
    expect(p.x).toBeCloseTo(sim0.x, 1);
    for (let i = 0; i < 50; i++) {
      s = step(s, []).state;
      tick();
      const q = s.players[0]!;
      expect(Math.abs(p.x - q.x)).toBeLessThan(0.5);
      expect(Math.abs(p.y - q.y)).toBeLessThan(0.5);
    }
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
    expect(pr.input({ kind: 'flick', vx: 1200, vy: 0 }, 0, 'rally', false)).toBe(true);
    const d = pr.update(50, s0, 103);
    expect(d.x).toBeGreaterThan(s0.x + 5);
    expect(d.vx).toBeGreaterThan(0);
  });

  it('follows a delayed server echo of the same dash without snapping, and ends where the server ends', () => {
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
        pr.input({ kind: 'flick', vx: 1300, vy: 0 }, t, 'rally', false);
        sent = { kind: 'flick', playerId: 'me', touchX: 0, touchY: 0, vx: 1300, vy: 0, renderTick: shown.tick };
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
    // a smooth path: no frame moves more than a dash frame (460 mm/s = 7.7 mm per tick) plus a little correction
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
    const far = standing({ x: rect.x + PLAYER_RADIUS_MM }); // > SNAP_MM from the drawn slime
    d = pr.update(CORRECT_MS + 3 * TICK_MS, far, 20);
    expect(d.x).toBeCloseTo(far.x);
  });

  it('ignores input outside a rally / point and within the 120 ms cooldown', () => {
    const pr = new SlimePredictor(court, rect);
    pr.update(0, standing(), 0);
    expect(pr.input({ kind: 'flick', vx: 900, vy: 0 }, 0, 'countdown', false)).toBe(false);
    expect(pr.input({ kind: 'flick', vx: 900, vy: 0 }, 0, 'rally', false)).toBe(true);
    expect(pr.input({ kind: 'flick', vx: -900, vy: 0 }, 60, 'rally', false)).toBe(false);
    expect(pr.input({ kind: 'flick', vx: -900, vy: 0 }, 130, 'rally', false)).toBe(true);
  });

  it('stays inside its own phone', () => {
    const pr = new SlimePredictor(court, rect);
    pr.update(0, standing(), 0);
    pr.input({ kind: 'flick', vx: 1500, vy: 0 }, 0, 'rally', false);
    let d = pr.update(0, standing(), 0);
    for (let t = 0; t < 600; t += TICK_MS) d = pr.update(t, standing(), 0);
    expect(d.x).toBeLessThanOrEqual(rect.x + rect.w - PLAYER_RADIUS_MM + 1e-9);
  });
});
