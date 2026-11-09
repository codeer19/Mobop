import { describe, expect, it } from 'vitest';
import {
  GHOST_RUN_HITBOX,
  GHOST_SLIDE_HITBOX,
  OBSTACLES,
  OBSTACLE_KINDS,
  SLIDE_TICKS,
  ghostHitbox,
  isGround,
  obstacleHitbox,
  obstacleWindow,
  overlaps,
  step,
  type ChaseEvent,
  type ChaseState,
  type Obstacle,
  type ObstacleKind,
} from '../src/index.js';
import { intent, runTicks, started, track4, withObstacles } from './helpers.js';

const GROUND = OBSTACLE_KINDS.filter((k) => isGround(k));
const OVERHEAD = OBSTACLE_KINDS.filter((k) => !isGround(k));

function clear(): ChaseState {
  return withObstacles(started(track4()), []);
}

/** A state with one obstacle `ahead` mm in front of the ghost anchor. */
function withOne(kind: ObstacleKind, ahead = 30): { s: ChaseState; o: Obstacle } {
  const s0 = started(track4());
  const o: Obstacle = { id: 1, kind, x: s0.ghost.x + ahead };
  return { s: withObstacles(s0, [o]), o };
}

/** Run until the ghost is past `o` (true) or the run is over (false); act once at run tick `at`. */
function passWithActionAt(s: ChaseState, o: Obstacle, kind: 'jump' | 'slide' | null, at: number): { ok: boolean; events: ChaseEvent[] } {
  const x1 = obstacleHitbox(o, s.track).x1;
  const events: ChaseEvent[] = [];
  for (let i = 0; i < 600; i++) {
    const r = step(s, kind && s.phaseTicks === at ? intent(s, kind) : []);
    events.push(...r.events);
    s = r.state;
    if (s.phase === 'over') return { ok: false, events };
    if (s.ghost.x + GHOST_SLIDE_HITBOX.x0 > x1 && s.ghost.onGround && s.ghost.state === 'run') return { ok: true, events };
  }
  return { ok: true, events };
}

describe('jump', () => {
  it('tap = jump: the ghost bottom rises at least 15 mm (above the tallest ground obstacle) and lands after ~0.6 s', () => {
    const s = clear();
    const floorY = s.track.floorY;
    let minY = floorY;
    let ticks = 0;
    let st = step(s, intent(s, 'jump'));
    expect(st.events).toEqual([{ type: 'jump', x: s.ghost.x }]);
    while (!st.state.ghost.onGround) {
      minY = Math.min(minY, st.state.ghost.y);
      ticks++;
      st = step(st.state, []);
    }
    const bottom = floorY - minY + GHOST_RUN_HITBOX.y0;
    expect(bottom).toBeGreaterThanOrEqual(15);
    const tallest = Math.max(...GROUND.map((k) => OBSTACLES[k].hitbox.y1));
    expect(bottom).toBeGreaterThan(tallest);
    expect(ticks).toBeGreaterThanOrEqual(34);
    expect(ticks).toBeLessThanOrEqual(37);
    expect(st.events.some((e) => e.type === 'land')).toBe(true);
    expect(st.state.ghost.state).toBe('run');
  });

  it('no multi-jump: taps in the air are ignored until landing', () => {
    let s = clear();
    const r1 = step(s, intent(s, 'jump'));
    s = r1.state;
    const jumps: ChaseEvent[] = [];
    for (let i = 0; i < 20; i++) {
      const vy = s.ghost.vy;
      const r = step(s, intent(s, 'jump'));
      jumps.push(...r.events.filter((e) => e.type === 'jump'));
      expect(r.state.ghost.vy).toBeGreaterThan(vy); // gravity only, no new take-off speed
      s = r.state;
    }
    expect(jumps).toEqual([]);
  });

  it.each(GROUND)('a jump at the earliest or latest feasible tick clears the %s; one tick later is too late', (kind) => {
    const { s, o } = withOne(kind, 45);
    const w = obstacleWindow(s.track, o)!;
    expect(w).not.toBeNull();
    expect(passWithActionAt(s, o, 'jump', w.earliest).ok).toBe(true);
    expect(passWithActionAt(s, o, 'jump', w.latest).ok).toBe(true);
    expect(passWithActionAt(s, o, 'jump', w.latest + 1).ok).toBe(false);
    expect(passWithActionAt(s, o, 'jump', w.earliest - 1).ok).toBe(false);
  });

  it('jumping into an overhead obstacle (its hang line) is a crash', () => {
    for (const kind of OVERHEAD) {
      const { s, o } = withOne(kind, 20);
      const r = passWithActionAt(s, o, 'jump', s.phaseTicks);
      expect(r.ok, kind).toBe(false);
      expect(r.events.find((e) => e.type === 'crash')).toMatchObject({ obstacleId: 1, kind });
    }
  });
});

describe('slide', () => {
  it('swipe down = slide for SLIDE_TICKS with the low hitbox, forward speed unchanged', () => {
    const s = clear();
    let a = step(s, intent(s, 'slide'));
    expect(a.events).toEqual([{ type: 'slide', x: s.ghost.x }]);
    let b = step(s, []).state;
    let slideTicks = 1;
    for (;;) {
      expect(a.state.ghost.x).toBe(b.ghost.x);
      if (a.state.ghost.state !== 'slide') break;
      expect(ghostHitbox(a.state.ghost).y0).toBeCloseTo(a.state.ghost.y - GHOST_SLIDE_HITBOX.y1, 9);
      a = step(a.state, []);
      b = step(b, []).state;
      slideTicks++;
    }
    expect(slideTicks).toBe(SLIDE_TICKS);
    expect(a.state.ghost.state).toBe('run');
  });

  it.each(OVERHEAD)('a sliding ghost passes under the %s; a running ghost crashes into it', (kind) => {
    const { s, o } = withOne(kind, 30);
    const w = obstacleWindow(s.track, o)!;
    expect(passWithActionAt(s, o, 'slide', w.latest).ok).toBe(true);
    expect(passWithActionAt(s, o, 'slide', w.earliest).ok).toBe(true);
    const run = passWithActionAt(s, o, null, 0);
    expect(run.ok).toBe(false);
    expect(run.events.find((e) => e.type === 'crash')).toMatchObject({ obstacleId: 1, kind });
    // Geometry: at the obstacle the slide box is below the hazard, the run box is not.
    const g = { x: o.x, y: s.track.floorY };
    expect(overlaps(ghostHitbox({ ...g, state: 'slide' }), obstacleHitbox(o, s.track))).toBe(false);
    expect(overlaps(ghostHitbox({ ...g, state: 'run' }), obstacleHitbox(o, s.track))).toBe(true);
  });

  it.each(GROUND)('a running or sliding ghost crashes into the %s', (kind) => {
    const { s, o } = withOne(kind, 30);
    const run = passWithActionAt(s, o, null, 0);
    expect(run.ok).toBe(false);
    expect(run.events.find((e) => e.type === 'crash')).toMatchObject({ obstacleId: 1, kind });
    const w = obstacleWindow(s.track, o)!;
    expect(passWithActionAt(s, o, 'slide', w.latest).ok).toBe(false);
  });

  it('a jump during a slide ends the slide', () => {
    const s = clear();
    let st = step(s, intent(s, 'slide')).state;
    st = runTicks(st, 10).state;
    expect(st.ghost.state).toBe('slide');
    const r = step(st, intent(st, 'jump'));
    expect(r.events).toEqual([{ type: 'jump', x: st.ghost.x }]);
    expect(r.state.ghost.state).toBe('jump');
    expect(r.state.ghost.onGround).toBe(false);
  });

  it('a slide in the air falls fast, then slides on landing', () => {
    const s = clear();
    let normal = step(s, intent(s, 'jump')).state;
    let fast = normal;
    for (let i = 0; i < 6; i++) {
      normal = step(normal, []).state;
      fast = step(fast, []).state;
    }
    const r = step(fast, intent(fast, 'slide'));
    expect(r.events).toEqual([]); // queued, not yet sliding
    expect(r.state.ghost.fastFall).toBe(true);
    fast = r.state;
    let fastTicks = 0;
    let landEvents: ChaseEvent[] = [];
    while (!fast.ghost.onGround) {
      const rr = step(fast, []);
      fast = rr.state;
      landEvents = rr.events;
      fastTicks++;
    }
    let normalTicks = 0;
    while (!normal.ghost.onGround) {
      normal = step(normal, []).state;
      normalTicks++;
    }
    expect(fastTicks).toBeLessThan(normalTicks - 3);
    expect(landEvents.map((e) => e.type)).toEqual(['land', 'slide']);
    expect(fast.ghost.state).toBe('slide');
    expect(normal.ghost.state).toBe('run');
  });
});
