/** QA fix wave 2026-11-07 (docs/qa/2026-11-07-report.md): pure UI logic behind QA-2, 3, 8, 10, 11 and calibration. */
import { describe, expect, it } from 'vitest';
import type { RenderFrame } from '../../src/net/contract.js';
import { debugHookEnabled } from '../../src/game/debug-hook.js';
import { CARD_SHORT_MM, CARD_WIDTH_MM, PX_PER_MM_KEY, PX_PER_MM_RANGE, canUseDetected, clearPxPerMm, readStoredPxPerMm } from '../../src/ui/device-metrics.js';
import { hudFromEvents, isFreshMatch, isStalePoint, POINT_MAX_LEAD_TICKS } from '../../src/ui/hud-logic.js';
import { finalResult, pauseDeadline, rosterToastsAllowed, secondsUntil, splitToasts } from '../../src/ui/lobby-logic.js';

function frame(o: Partial<RenderFrame> = {}): RenderFrame {
  return {
    tick: 100,
    ball: { x: 0, y: 0, vx: 0, vy: 0 },
    ballAngle: 0,
    players: [],
    phase: 'rally',
    phaseTicks: 0,
    paused: false,
    score: [0, 0],
    serving: 0,
    touches: { team: null, count: 0 },
    clockTicks: 0,
    goldenPoint: false,
    winner: null,
    mood: 'happy',
    ...o,
  };
}

describe('QA-2 results use the newest authoritative state', () => {
  it('prefers latest() when it reports a winner, even over the matchEnd event result', () => {
    expect(finalResult(frame({ winner: 1, score: [0, 7] }), { winner: 1, score: [0, 6] })).toEqual({ winner: 1, score: [0, 7] });
    expect(finalResult(frame({ winner: 1, score: [0, 7] }), null)).toEqual({ winner: 1, score: [0, 7] });
  });

  it('falls back to the matchEnd event, then to the latest frame, then to 0-0', () => {
    expect(finalResult(frame({ score: [0, 6] }), { winner: 1, score: [0, 7] })).toEqual({ winner: 1, score: [0, 7] });
    expect(finalResult(frame({ score: [3, 2] }), null)).toEqual({ winner: null, score: [3, 2] });
    expect(finalResult(null, null)).toEqual({ winner: null, score: [0, 0] });
  });
});

describe('QA-3 toasts', () => {
  it('shows join / leave toasts only in the match and on results', () => {
    expect(rosterToastsAllowed('lobby')).toBe(false);
    expect(rosterToastsAllowed('arranging')).toBe(false);
    expect(rosterToastsAllowed('menu')).toBe(false);
    expect(rosterToastsAllowed('playing')).toBe(true);
    expect(rosterToastsAllowed('results')).toBe(true);
  });

  it('puts errors in the top stack and everything else at the bottom, at most 2 each, newest last', () => {
    const items = [
      { id: 1, error: true },
      { id: 2 },
      { id: 3, error: true },
      { id: 4, error: true },
      { id: 5 },
      { id: 6 },
    ];
    const { top, bottom } = splitToasts(items);
    expect(top.map((t) => t.id)).toEqual([3, 4]);
    expect(bottom.map((t) => t.id)).toEqual([5, 6]);
  });
});

describe('QA-8 pause countdown', () => {
  it('derives the deadline from each game:paused and counts down from it', () => {
    const d = pauseDeadline(30, 1000);
    expect(d).toBe(31_000);
    expect(secondsUntil(d, 1000)).toBe(30);
    expect(secondsUntil(d, 1001)).toBe(30);
    expect(secondsUntil(d, 2000)).toBe(29);
    expect(secondsUntil(d, 40_000)).toBe(0);
    // A later message (another player dropped) restarts from its own secondsLeft.
    expect(secondsUntil(pauseDeadline(30, 20_000), 20_000)).toBe(30);
    expect(pauseDeadline(-3, 5)).toBe(5);
  });
});

describe('QA-11 HUD follows the released point event', () => {
  const point = { scorer: 1 as const, tick: 200, score: [2, 4] as [number, number] };

  it('shows the event score and banner while the polled frame is behind the event', () => {
    expect(hudFromEvents(frame({ tick: 190, score: [2, 3] }), point)).toEqual({ score: [2, 4], showPoint: true });
    expect(hudFromEvents(null, point)).toEqual({ score: [2, 4], showPoint: true });
  });

  it('hands back to the frame once it reaches the event tick', () => {
    expect(hudFromEvents(frame({ tick: 205, phase: 'point', score: [2, 4] }), point)).toEqual({ score: [2, 4], showPoint: true });
    expect(hudFromEvents(frame({ tick: 300, phase: 'rally', score: [2, 4] }), point)).toEqual({ score: [2, 4], showPoint: false });
    expect(hudFromEvents(frame({ score: [1, 1] }), null)).toEqual({ score: [1, 1], showPoint: false });
  });
});

describe('BUG-1 stale point mark after a rematch', () => {
  const old = { scorer: 1 as const, tick: 2300, score: [1, 3] as [number, number] };

  it('ignores a point mark far ahead of the frame (previous match) for score and banner', () => {
    expect(hudFromEvents(frame({ tick: 230, phase: 'rally', score: [0, 0] }), old)).toEqual({ score: [0, 0], showPoint: false });
    expect(hudFromEvents(frame({ tick: 230, phase: 'point', score: [1, 0] }), old)).toEqual({ score: [1, 0], showPoint: false });
    expect(isStalePoint(frame({ tick: 230 }), old)).toBe(true);
  });

  it('still lets a point slightly ahead of the frame win', () => {
    const fresh = { scorer: 0 as const, tick: 236, score: [1, 0] as [number, number] };
    expect(hudFromEvents(frame({ tick: 230, phase: 'rally', score: [0, 0] }), fresh)).toEqual({ score: [1, 0], showPoint: true });
    const edge = { ...fresh, tick: 230 + POINT_MAX_LEAD_TICKS };
    expect(hudFromEvents(frame({ tick: 230, phase: 'rally', score: [0, 0] }), edge)).toEqual({ score: [1, 0], showPoint: true });
    expect(isStalePoint(frame({ tick: 230 }), fresh)).toBe(false);
  });

  it('hands back to the frame once it catches up', () => {
    const fresh = { scorer: 0 as const, tick: 236, score: [1, 0] as [number, number] };
    expect(hudFromEvents(frame({ tick: 240, phase: 'point', score: [1, 0] }), fresh)).toEqual({ score: [1, 0], showPoint: true });
    expect(hudFromEvents(frame({ tick: 400, phase: 'rally', score: [1, 0] }), fresh)).toEqual({ score: [1, 0], showPoint: false });
  });

  it('detects a new match starting (countdown at 0-0)', () => {
    expect(isFreshMatch(frame({ phase: 'countdown', score: [0, 0] }))).toBe(true);
    expect(isFreshMatch(frame({ phase: 'countdown', score: [2, 1] }))).toBe(false);
    expect(isFreshMatch(frame({ phase: 'rally', score: [0, 0] }))).toBe(false);
    expect(isFreshMatch(null)).toBe(false);
  });
});

describe('QA-10 debug hook gate', () => {
  it('is on only for VITE_DEBUG_HOOK=1', () => {
    expect(debugHookEnabled('1')).toBe(true);
    expect(debugHookEnabled(undefined)).toBe(false);
    expect(debugHookEnabled('true')).toBe(false);
    expect(debugHookEnabled('0')).toBe(false);
  });
});

describe('screen-size calibration', () => {
  it('uses the card short side, which fits across a portrait phone (the long side does not)', () => {
    expect(CARD_SHORT_MM).toBeCloseTo(53.98);
    // Bar on screen = CARD_SHORT_MM * pxPerMm; screen = widthMm * pxPerMm. A typical 390 px phone is ~70 mm wide
    // (5.6 px/mm): the bar is 302 px of 390, while the 85.6 mm long side would be 479 px.
    const p = 5.6;
    expect(CARD_SHORT_MM * p).toBeLessThan(390);
    expect(CARD_WIDTH_MM * p).toBeGreaterThan(390);
    expect(CARD_SHORT_MM * PX_PER_MM_RANGE.min).toBeGreaterThan(56);
  });

  it('offers "Use detected" only with a native value and a manual override, and clearing restores detection', () => {
    expect(canUseDetected(5.9, 6.3)).toBe(true);
    expect(canUseDetected(null, 6.3)).toBe(false);
    expect(canUseDetected(5.9, null)).toBe(false);
    const data = new Map<string, string>([[PX_PER_MM_KEY, '5.9']]);
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    expect(readStoredPxPerMm(store)).toBe(5.9);
    clearPxPerMm(store);
    expect(readStoredPxPerMm(store)).toBeNull();
    expect(() => clearPxPerMm(null)).not.toThrow();
  });
});
