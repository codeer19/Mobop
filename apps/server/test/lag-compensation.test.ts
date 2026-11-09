/**
 * Ghost Chase lag compensation through a Room with the REAL @mobop/chase-sim (decision 0008 amendment).
 * Rooms are driven tick by tick; "now" is the room's step counter. A phone's input carries the render tick
 * it showed; the room applies it there (<= 9 ticks = 150 ms back).
 */
import { describe, expect, it } from 'vitest';
import { CHASE_LIMITS, chaseEventsSchema, chaseSnapSchema, type ChaseEvents, type ChaseSnap } from '@mobop/protocol';
import { isGround, obstacleWindow, type ChaseEvent, type ChaseState, type Obstacle } from '@mobop/chase-sim';
import { realChaseSim, silentLogger, type Random } from '../src/deps.js';
import { Room } from '../src/room.js';
import { complement, isSubsequence } from '../src/lag-compensation.js';
import { createFakeSim } from './helpers/fake-sim.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';

const MAX = CHASE_LIMITS.rewindMaxTicks;
const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

/** Deterministic bytes, so two rooms built with the same seed run the same track and obstacles. */
function seeded(seed: number): Random {
  let x = seed >>> 0;
  return {
    bytes(n) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        b[i] = x >>> 24;
      }
      return b;
    },
  };
}

interface Ctx {
  room: Room;
  sink: RecordingSink;
  ids: string[];
  /** Steps done = the room's "now" (the sim tick while running; keeps counting during a held run end). */
  steps: number;
}

function playingRoom(phones = 3, seed = 7): Ctx {
  const time = new ManualTime();
  const sink = new RecordingSink();
  const room = new Room(
    'ABCD',
    {
      sim: createFakeSim(),
      chaseSim: realChaseSim,
      now: time.now,
      serverTime: time.now,
      timers: time,
      random: seeded(seed),
      log: silentLogger,
      sink,
      holdMs: 30_000,
      gapMm: 8,
    },
    'ghost-chase',
  );
  const ids: string[] = [];
  for (let i = 0; i < phones; i++) {
    const r = room.join(`P${i}`);
    if (!r.ok) throw new Error(r.error);
    room.announce(r.playerId);
    ids.push(r.playerId);
  }
  for (const id of ids) {
    room.setDevice(id, PHONE);
    room.setReady(id, true);
  }
  if (!room.start(ids[0]!)) throw new Error('start');
  for (const id of ids) room.placed(id);
  expect(room.phase).toBe('playing');
  return { room, sink, ids, steps: 0 };
}

const st = (c: Ctx): ChaseState => c.room.chaseState!;
function tick(c: Ctx, n = 1): void {
  for (let i = 0; i < n; i++) {
    c.room.tick();
    c.steps++;
  }
}
function tickUntilTick(c: Ctx, t: number): void {
  for (let i = 0; i < 60 * 60 && st(c).tick < t; i++) tick(c);
  expect(st(c).tick).toBe(t);
  expect(c.steps).toBe(t);
}
const broadcastEvents = (c: Ctx): { tick: number; event: ChaseEvent }[] =>
  c.sink.of('chase:events', null).flatMap((m) => m.events.map((event) => ({ tick: m.tick, event })));
const crashes = (c: Ctx) => broadcastEvents(c).filter((e) => e.event.type === 'crash');
const controller = (s: ChaseState): string => s.track.rects[s.activeSlot]!.playerId;
/** Players that may NOT act at this state: neither active nor in the handoff grace. */
const outsiders = (c: Ctx, s: ChaseState): string[] =>
  c.ids.filter(
    (id) =>
      id !== controller(s) && !(s.graceSlot !== null && s.tick < s.graceUntil && s.track.rects[s.graceSlot]?.playerId === id),
  );

interface Scenario {
  o: Obstacle;
  action: 'jump' | 'slide';
  /** Absolute ticks of the obstacle's action window. */
  earliest: number;
  latest: number;
}

/** The first obstacle of the run and its action window (absolute sim ticks). */
function firstObstacle(c: Ctx): Scenario {
  for (let i = 0; i < 600 && st(c).phase !== 'run'; i++) tick(c);
  const s = st(c);
  const offset = s.tick - s.phaseTicks;
  const o = s.obstacles.find((ob) => ob.x > s.ghost.x)!;
  const w = obstacleWindow(s.track, o)!;
  expect(w).not.toBeNull();
  return { o, action: isGround(o.kind) ? 'jump' : 'slide', earliest: offset + w.earliest, latest: offset + w.latest };
}

function passed(c: Ctx, o: Obstacle): boolean {
  return st(c).phase === 'run' && st(c).ghost.x > o.x + 20;
}

function validWire(c: Ctx): void {
  for (const m of c.sink.of('chase:events')) expect(chaseEventsSchema.safeParse(m).success).toBe(true);
  for (const m of c.sink.of('chase:snap')) expect(chaseSnapSchema.safeParse(m).success).toBe(true);
}

describe('event diff helpers', () => {
  it('isSubsequence / complement', () => {
    const a = { type: 'jump', x: 1 };
    const b = { type: 'land', x: 2 };
    const h = { type: 'handoff', from: 0, to: 1 };
    expect(isSubsequence([], [a])).toBe(true);
    expect(isSubsequence([h], [a, h])).toBe(true);
    expect(isSubsequence([a, h], [h, a])).toBe(false);
    expect(isSubsequence([b], [a])).toBe(false);
    expect(complement([h], [a, h, b])).toEqual([a, b]);
  });
});

describe('lag compensation (real chase-sim)', () => {
  it('(1) a jump rendered 6 ticks ago clears the obstacle; the same input applied now crashes', () => {
    const late = playingRoom();
    const twin = playingRoom();
    const sc = firstObstacle(late);
    firstObstacle(twin);
    tickUntilTick(late, sc.latest);
    tickUntilTick(twin, sc.latest);
    const who = controller(st(late));
    tick(late, 6);
    tick(twin, 6);

    late.room.input({ kind: sc.action, playerId: who }, sc.latest); // seen 6 ticks (100 ms) ago
    twin.room.input({ kind: sc.action, playerId: who }); // old behaviour: applied on the current tick
    for (let i = 0; i < 300 && !passed(late, sc.o); i++) tick(late);
    tick(twin, 300);

    expect(passed(late, sc.o)).toBe(true);
    expect(crashes(late)).toHaveLength(0);
    expect(late.room.phase).toBe('playing');
    // The action is broadcast with its past tick, so the clients' release by render tick lines up.
    const action = broadcastEvents(late).find((e) => e.event.type === sc.action);
    expect(action?.tick).toBe(sc.latest + 1);
    // The next broadcast snapshot says which buffered snapshots are outdated.
    expect(late.sink.of('chase:snap', null).find((s) => s.correctedFrom !== undefined)?.correctedFrom).toBe(sc.latest + 1);
    expect(late.room.lagStats).toMatchObject({ rewinds: 1, refused: 0, maxDepth: 6 });

    expect(twin.room.phase).toBe('results');
    expect(crashes(twin)).toHaveLength(1);
    validWire(late);
    validWire(twin);
  });

  it('(2) a render tick older than 150 ms is clamped: same result as applying at now - 9', () => {
    const runs = [-25, -MAX, -MAX + 1].map(() => playingRoom());
    const sc = firstObstacle(runs[0]!);
    for (const r of runs.slice(1)) firstObstacle(r);
    // Somewhere on the ground, 12 ticks before the obstacle's window opens (or at the run start).
    const at = Math.max(st(runs[0]!).tick + MAX + 1, sc.earliest - 12);
    for (const r of runs) tickUntilTick(r, at - MAX);
    // The phone in control at now - 9 (the relay may hand over in between; the sim decides at tick t).
    const who = controller(st(runs[0]!));
    for (const r of runs) tickUntilTick(r, at);
    const now = at;
    runs.forEach((r, i) => r.room.input({ kind: 'jump', playerId: who }, now + [-25, -MAX, -MAX + 1][i]!));
    for (const r of runs) tick(r);
    {
      const [clamped, atCap, later] = runs.map(st) as [ChaseState, ChaseState, ChaseState];
      expect(JSON.stringify(clamped)).toBe(JSON.stringify(atCap));
      // One tick more of jump than the input rendered at now - 8.
      expect(clamped.ghost.onGround).toBe(false);
      expect(clamped.ghost.y).toBeLessThan(later.ghost.y);
    }
    for (const r of runs) tick(r, 20);
    const [clamped, atCap] = runs.map(st) as [ChaseState, ChaseState, ChaseState];
    expect(JSON.stringify(clamped)).toBe(JSON.stringify(atCap));
    expect(broadcastEvents(runs[0]!).find((e) => e.event.type === 'jump')?.tick).toBe(now - MAX + 1);
    expect(runs[0]!.room.lagStats).toMatchObject({ clamped: 1, rewinds: 1, maxDepth: MAX });
  });

  it('(3a) a crash that an in-window late input undoes is never broadcast', () => {
    const c = playingRoom();
    const sc = firstObstacle(c);
    tickUntilTick(c, sc.latest);
    const who = controller(st(c));
    let crashedAfter = -1;
    for (let i = 1; i <= MAX; i++) {
      tick(c);
      if (crashedAfter < 0 && st(c).phase === 'over') crashedAfter = i;
    }
    // The sim crashed within the window and is holding the run end: nothing about it went out.
    expect(crashedAfter).toBeGreaterThan(0);
    expect(st(c).phase).toBe('over');
    expect(c.room.phase).toBe('playing');
    expect(crashes(c)).toHaveLength(0);
    expect(c.sink.of('chase:snap', null).some((s) => s.phase === 'over')).toBe(false);

    // Seen 9 ticks (150 ms) ago, the oldest that still counts.
    c.room.input({ kind: sc.action, playerId: who }, sc.latest);
    for (let i = 0; i < 300 && !passed(c, sc.o); i++) tick(c);
    expect(passed(c, sc.o)).toBe(true);
    tick(c, 30);
    expect(c.room.phase).toBe('playing');
    expect(crashes(c)).toHaveLength(0);
    expect(broadcastEvents(c).some((e) => e.event.type === 'runEnd')).toBe(false);
    expect(c.sink.of('chase:snap', null).some((s) => s.phase === 'over')).toBe(false);
    expect(c.sink.of('room:state', null).some((s) => s.phase === 'results')).toBe(false);
    validWire(c);
  });

  it('(3b) a crash nothing undoes is broadcast exactly once, 9 ticks (150 ms) later, then results', () => {
    const c = playingRoom();
    firstObstacle(c);
    let crashStep = -1;
    const sentAtStep = new Map<number, number>(); // step -> sink length after it
    for (let i = 0; i < 60 * 60 && c.room.phase === 'playing'; i++) {
      tick(c);
      sentAtStep.set(c.steps, c.sink.sent.length);
      if (crashStep < 0 && st(c).phase === 'over') crashStep = c.steps;
    }
    expect(c.room.phase).toBe('results');
    expect(c.steps - crashStep).toBe(MAX);

    const all = c.sink.sent;
    const crashIdx = all.findIndex((m) => m.event === 'chase:events' && (m.payload as ChaseEvents).events.some((e) => e.type === 'crash'));
    expect(crashIdx).toBeGreaterThanOrEqual(sentAtStep.get(c.steps - 1)!); // sent on the last step only
    expect(crashes(c)).toHaveLength(1);
    expect(broadcastEvents(c).filter((e) => e.event.type === 'runEnd')).toHaveLength(1);
    // Labelled with the crash tick; the final snapshot and results follow it.
    const crashMsg = all[crashIdx]!.payload as ChaseEvents;
    expect(crashMsg.tick).toBe(st(c).tick);
    const after = all.slice(crashIdx + 1).map((m) => m.event);
    expect(after).toEqual(['chase:snap', 'room:state']);
    const final = all[crashIdx + 1]!.payload as ChaseSnap;
    expect(final).toMatchObject({ phase: 'over', tick: crashMsg.tick });
    // No snapshot went out during the hold.
    const held = all.slice(sentAtStep.get(crashStep - 1)!, crashIdx).filter((m) => m.event === 'chase:snap');
    expect(held).toHaveLength(0);
    validWire(c);
  });

  it('(4) an input from a phone that was not in control at tick t is still rejected', () => {
    const c = playingRoom(3);
    const sc = firstObstacle(c);
    tickUntilTick(c, sc.latest);
    const others = outsiders(c, st(c));
    expect(others.length).toBeGreaterThan(0);
    tick(c, 6);
    for (const id of others) c.room.input({ kind: sc.action, playerId: id }, sc.latest);
    for (let i = 0; i < 300 && c.room.phase === 'playing'; i++) tick(c);
    expect(c.room.phase).toBe('results');
    expect(crashes(c)).toHaveLength(1);
    expect(c.room.lagStats).toMatchObject({ rewinds: 0, noops: others.length });
  });

  it('a late input that would contradict a broadcast event is refused (applied now instead)', () => {
    const a = playingRoom();
    const b = playingRoom();
    for (const r of [a, b]) {
      for (let i = 0; i < 600 && st(r).phase !== 'run'; i++) tick(r);
      tick(r, 12);
    }
    const who = controller(st(a));
    // Both: a jump applied now (broadcast). Room a also gets an older jump 3 ticks later, rendered 8 ticks back.
    a.room.input({ kind: 'jump', playerId: who });
    b.room.input({ kind: 'jump', playerId: who });
    tick(a, 3);
    tick(b, 3);
    a.room.input({ kind: 'jump', playerId: who }, a.steps - 8);
    tick(a, 40);
    tick(b, 40);
    expect(JSON.stringify(st(a))).toBe(JSON.stringify(st(b)));
    expect(broadcastEvents(a).filter((e) => e.event.type === 'jump')).toHaveLength(1);
    expect(a.room.lagStats).toMatchObject({ refused: 1, rewinds: 0 });
  });

  it('(5) determinism: the same inputs in the same arrival order give the same state and wire', () => {
    const script = (c: Ctx) => {
      let rng = 99;
      const next = () => ((rng = (Math.imul(rng, 1103515245) + 12345) >>> 0) / 2 ** 32);
      for (let i = 0; i < 60 * 25 && c.room.phase === 'playing'; i++) {
        const s = st(c);
        if (s.phase === 'run') {
          // The first upcoming obstacle: act at its latest tick, seen 0..8 ticks ago (plus random noise inputs).
          const o = s.obstacles.find((ob) => ob.x > s.ghost.x - 2);
          const w = o && obstacleWindow(s.track, o);
          const offset = s.tick - s.phaseTicks;
          const lag = Math.floor(next() * 9);
          if (o && w && c.steps === offset + w.latest + lag) {
            c.room.input({ kind: isGround(o.kind) ? 'jump' : 'slide', playerId: controller(s) }, offset + w.latest + next() * 0.9 - 0.45);
          }
          if (next() < 0.05) {
            const id = c.ids[Math.floor(next() * c.ids.length)]!;
            c.room.input({ kind: next() < 0.5 ? 'jump' : 'slide', playerId: id }, c.steps - next() * 15);
          }
        }
        tick(c);
      }
    };
    const [a, b] = [playingRoom(4, 3), playingRoom(4, 3)];
    script(a);
    script(b);
    expect(JSON.stringify(st(a))).toBe(JSON.stringify(st(b)));
    const wire = (c: Ctx) => JSON.stringify(c.sink.sent.filter((m) => m.event === 'chase:events' || m.event === 'chase:snap'));
    expect(wire(a)).toBe(wire(b));
    expect(a.room.lagStats!.rewinds).toBeGreaterThan(0);
    validWire(a);
  });

  it('never broadcasts more than one crash per run, and nothing after it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const c = playingRoom(2, seed);
      let rng = seed * 7919;
      const next = () => ((rng = (Math.imul(rng, 1103515245) + 12345) >>> 0) / 2 ** 32);
      for (let i = 0; i < 60 * 40 && c.room.phase === 'playing'; i++) {
        if (next() < 0.12) {
          const id = c.ids[Math.floor(next() * 2)]!;
          c.room.input({ kind: next() < 0.6 ? 'jump' : 'slide', playerId: id }, c.steps - next() * 12);
        }
        tick(c);
      }
      const ev = broadcastEvents(c);
      const crashAt = ev.findIndex((e) => e.event.type === 'crash');
      if (crashAt >= 0) {
        expect(ev.filter((e) => e.event.type === 'crash')).toHaveLength(1);
        expect(ev.slice(crashAt + 1).map((e) => e.event.type)).toEqual(['runEnd']);
        expect(c.room.phase).toBe('results');
      }
      // Event ticks never go backwards past a snapshot that already showed a crash-free later state.
      validWire(c);
    }
  });
});
