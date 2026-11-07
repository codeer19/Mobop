import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, COUNTDOWN_TICKS, SERVE_HOLD_TICKS, buildCourt, createMatch, step, type SimState } from '@mobop/sim';
import { canHitNow, isWaitingForServe, playPrompt, type PlayFrame } from '../../src/game/play-state.js';

const court = buildCourt([
  { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'b', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'c', team: 1, widthMm: 70, heightMm: 150 },
  { playerId: 'd', team: 1, widthMm: 70, heightMm: 150 },
]);
const [A, B, C, D] = court.rects as [typeof court.rects[number], typeof court.rects[number], typeof court.rects[number], typeof court.rects[number]];

function frame(over: Partial<Omit<PlayFrame, 'ball'>> & { ball?: Partial<PlayFrame['ball']> } = {}): PlayFrame {
  const { ball, ...rest } = over;
  return {
    phase: 'rally',
    paused: false,
    serving: 0,
    touches: { team: 0, count: 1 },
    ...rest,
    ball: { x: 113, y: 60, vx: 50, vy: 100, ...ball },
  };
}

/** Plays the real sim to the start of the serve hold (coral serves). */
function simWaiting(): SimState {
  let s: SimState = { ...createMatch(court, { seed: 1 }), serving: 0 };
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  return s;
}

describe('waiting for serve (inferred from the snapshot)', () => {
  it('matches the sim serve hold from start to auto toss, and not after a serve hit', () => {
    let s = simWaiting();
    for (let i = 0; i < SERVE_HOLD_TICKS - 1; i++) {
      expect(s.serveHoldTicks).toBeGreaterThan(0);
      expect(isWaitingForServe(s)).toBe(true);
      s = step(s, []).state;
    }
    // last hold tick: the auto toss gives Bloop its upward speed
    s = step(s, []).state;
    expect(s.serveHoldTicks).toBe(0);
    expect(isWaitingForServe(s)).toBe(false);
    const served = step(simWaiting(), [{ kind: 'tap', playerId: 'b', touchX: 100, touchY: 140, renderTick: 0 }]).state;
    expect(served.serveHoldTicks).toBe(0);
    expect(isWaitingForServe(served)).toBe(false);
  });

  it('is false outside the rally and for a moving ball', () => {
    expect(isWaitingForServe(frame({ touches: { team: null, count: 0 }, ball: { vx: 0, vy: 0 } }))).toBe(true);
    expect(isWaitingForServe(frame({ phase: 'countdown', touches: { team: null, count: 0 }, ball: { vx: 0, vy: 0 } }))).toBe(false);
    expect(isWaitingForServe(frame({ touches: { team: null, count: 0 }, ball: { vx: 0, vy: -250 } }))).toBe(false);
  });
});

describe('prompts and cosmetic prediction', () => {
  const waiting = frame({ touches: { team: null, count: 0 }, ball: { x: 113, y: 37.5, vx: 0, vy: 0 }, serving: 0 });

  it('YOUR SERVE — TAP! on the serving phone under Bloop, YOUR SERVE on its teammate, WAITING on the other team', () => {
    expect(playPrompt(waiting, B)).toBe('serve');
    expect(playPrompt(waiting, A)).toBe('serveTeam');
    expect(playPrompt(waiting, C)).toBe('waitServe');
    expect(playPrompt(waiting, D)).toBe('waitServe');
    expect(canHitNow(waiting, B)).toBe(true);
    expect(canHitNow(waiting, A)).toBe(false);
    expect(canHitNow({ ...waiting, ball: { ...waiting.ball, x: 191 }, serving: 0 }, C)).toBe(false); // receiving team
  });

  it('TAP! whenever Bloop is over this phone during the rally, up to one radius above the screen', () => {
    expect(playPrompt(frame(), B)).toBe('tap');
    expect(playPrompt(frame(), A)).toBeNull();
    expect(playPrompt(frame(), C)).toBeNull();
    expect(playPrompt(frame({ ball: { y: -BALL_RADIUS_MM } }), B)).toBe('tap');
    expect(playPrompt(frame({ ball: { y: -BALL_RADIUS_MM - 1 } }), B)).toBeNull();
    expect(playPrompt(frame({ ball: { x: 74 } }), A)).toBeNull(); // in the gap
    expect(canHitNow(frame(), B)).toBe(true);
    expect(canHitNow(frame(), A)).toBe(false);
  });

  it('no prompt and no prediction outside a live rally', () => {
    for (const f of [frame({ phase: 'countdown' }), frame({ phase: 'point' }), frame({ paused: true }), null]) {
      expect(playPrompt(f, B)).toBeNull();
      expect(canHitNow(f, B)).toBe(false);
    }
  });
});
