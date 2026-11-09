import { describe, expect, it } from 'vitest';
import { HANDOFF_GRACE_TICKS, buildTrack, controlSlotAt, step, type ChaseEvent, type ChaseIntent, type ChaseState } from '../src/index.js';
import { activePlayer, runTicks, slots, started, track4, withObstacles } from './helpers.js';

const jumpBy = (playerId: string): ChaseIntent[] => [{ kind: 'jump', playerId }];

/** Run without obstacles until the next handoff; returns the state right after it and the event. */
function untilHandoff(s: ChaseState): { s: ChaseState; e: ChaseEvent; xBefore: number } {
  for (let i = 0; i < 5000; i++) {
    const xBefore = s.ghost.x;
    const r = step(s, []);
    const e = r.events.find((x) => x.type === 'handoff');
    s = r.state;
    if (e) return { s, e, xBefore };
  }
  throw new Error('no handoff');
}

describe('relay control', () => {
  it('only the phone that shows the ghost controls it; other phones are ignored', () => {
    const s = withObstacles(started(track4()), []);
    expect(s.activeSlot).toBe(0);
    for (const p of ['p2', 'p3', 'p4', 'stranger']) {
      const r = step(s, jumpBy(p));
      expect(r.events.filter((e) => e.type === 'jump')).toEqual([]);
      expect(r.state.ghost.onGround).toBe(true);
    }
    expect(step(s, jumpBy('p1')).events.some((e) => e.type === 'jump')).toBe(true);
    expect(step(s, [{ kind: 'slide', playerId: 'p2' }]).state.ghost.state).toBe('run');
  });

  it('control passes at the middle of every gap, including the loop gap back to phone 1', () => {
    const t = buildTrack(slots([70, 64, 76, 58]), { gapMm: 10 });
    let s = withObstacles(started(t), []);
    const seen: { from: number; to: number; at: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const h = untilHandoff(s);
      s = h.s;
      if (h.e.type !== 'handoff') throw new Error('unexpected');
      const to = h.e.to;
      // boundary = rect.x - gap/2 (wrapped); the ghost crossed it during this step
      const boundary = t.rects[to]!.x - t.gapMm / 2;
      const loops = Math.floor((s.ghost.x - boundary) / t.length);
      const b = boundary + loops * t.length;
      expect(h.xBefore).toBeLessThan(b);
      expect(s.ghost.x).toBeGreaterThanOrEqual(b);
      expect(s.activeSlot).toBe(to);
      expect(activePlayer(s)).toBe(`p${to + 1}`);
      seen.push({ from: h.e.from, to, at: Math.round(b) });
    }
    expect(seen.map((x) => [x.from, x.to])).toEqual([[0, 1], [1, 2], [2, 3], [3, 0], [0, 1]]);
    // Loop gap: from phone 4 back to phone 1 in the middle of the gap after phone 4.
    expect(seen[3]!.at).toBe(Math.round(t.length - t.gapMm / 2));
  });

  it('after a handoff the previous phone keeps control only until graceUntil; the new phone has it at once', () => {
    const s0 = withObstacles(started(track4()), []);
    const { s } = untilHandoff(s0);
    expect(s.activeSlot).toBe(1);
    expect(s.graceSlot).toBe(0);
    expect(s.graceUntil).toBe(s.tick + HANDOFF_GRACE_TICKS);
    // previous phone, inside the grace window: accepted
    const late = runTicks(s, HANDOFF_GRACE_TICKS - 1).state;
    expect(late.tick).toBe(late.graceUntil - 1);
    expect(step(late, jumpBy('p1')).events.some((e) => e.type === 'jump')).toBe(true);
    // at graceUntil: ignored
    const after = runTicks(s, HANDOFF_GRACE_TICKS).state;
    expect(after.tick).toBe(after.graceUntil);
    expect(step(after, jumpBy('p1')).events).toEqual([]);
    // the new phone right away; a third phone never
    expect(step(s, jumpBy('p2')).events.some((e) => e.type === 'jump')).toBe(true);
    expect(step(s, jumpBy('p3')).events).toEqual([]);
  });

  it('with one phone there is never a handoff', () => {
    const t = buildTrack(slots([60]), { gapMm: 8 });
    const s = withObstacles(started(t), []);
    const { state, events } = runTicks(s, 600);
    expect(state.ghost.x - s.ghost.x).toBeGreaterThan(3 * t.length);
    expect(events.filter((e) => e.type === 'handoff')).toEqual([]);
    expect(state.activeSlot).toBe(0);
    expect(controlSlotAt(t, state.ghost.x)).toBe(0);
    expect(step(state, jumpBy('p1')).events.some((e) => e.type === 'jump')).toBe(true);
  });
});
