import { beforeEach, describe, expect, it } from 'vitest';
import {
  CHASE_LIMITS,
  chaseEventsSchema,
  chaseLayoutSchema,
  chaseSnapSchema,
  roomStateSchema,
  type DeviceInfo,
  type GameId,
} from '@mobop/protocol';
import { cryptoRandom, silentLogger, type ChaseSimApi } from '../src/deps.js';
import { Room } from '../src/room.js';
import { RoomRegistry } from '../src/room-registry.js';
import { createFakeChaseSim, type FakeChaseSim } from './helpers/fake-chase-sim.js';
import { createFakeSim, type FakeSim } from './helpers/fake-sim.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';

const HOLD = 30_000;
const PHONE: DeviceInfo = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
const WIDE: DeviceInfo = { widthMm: 75, heightMm: 160, pxPerMm: 6 };

let time: ManualTime;
let sink: RecordingSink;
let sim: FakeSim;
let chase: FakeChaseSim;

function makeRoom(gameId?: GameId, chaseSim: ChaseSimApi = chase): Room {
  return new Room(
    'ABCD',
    {
      sim,
      chaseSim,
      now: time.now,
      serverTime: time.now,
      timers: time,
      random: cryptoRandom,
      log: silentLogger,
      sink,
      holdMs: HOLD,
      gapMm: 8,
    },
    gameId,
  );
}

function readyRoom(n: number, gameId: GameId = 'ghost-chase', chaseSim?: ChaseSimApi) {
  const room = makeRoom(gameId, chaseSim);
  const ids: string[] = [];
  const tokens = new Map<string, string>();
  for (let i = 0; i < n; i++) {
    const r = room.join(`P${i}`);
    if (!r.ok) throw new Error('join');
    room.announce(r.playerId);
    ids.push(r.playerId);
    tokens.set(r.playerId, r.seatToken);
  }
  ids.forEach((id, i) => {
    room.setDevice(id, i === 1 ? WIDE : PHONE);
    room.setReady(id, true);
  });
  return { room, ids, tokens };
}

function playing(n: number) {
  const ctx = readyRoom(n);
  expect(ctx.room.start(ctx.ids[0]!)).toBe(true);
  for (const id of ctx.ids) ctx.room.placed(id);
  expect(ctx.room.phase).toBe('playing');
  return ctx;
}

beforeEach(() => {
  time = new ManualTime();
  sink = new RecordingSink();
  sim = createFakeSim();
  chase = createFakeChaseSim();
});

describe('driver selection', () => {
  it('a room without a gameId is Slime Volley; the game id is in every room:state', () => {
    const sv = makeRoom();
    expect(sv.gameId).toBe('slime-volley');
    sv.announce(seatOnly(sv, 'A'));
    expect(sink.last('room:state')?.gameId).toBe('slime-volley');
    const gc = makeRoom('ghost-chase');
    gc.announce(seatOnly(gc, 'A'));
    expect(sink.last('room:state')?.gameId).toBe('ghost-chase');
    expect(roomStateSchema.safeParse(sink.last('room:state')).success).toBe(true);
  });

  it('the registry creates rooms for the requested game and defaults to Slime Volley', () => {
    const reg = new RoomRegistry({
      sim,
      chaseSim: chase,
      now: time.now,
      serverTime: time.now,
      timers: time,
      random: cryptoRandom,
      log: silentLogger,
      holdMs: HOLD,
      gapMm: 8,
      emptyRoomMs: 60_000,
      sinkFor: () => sink,
    });
    expect(reg.create().gameId).toBe('slime-volley');
    expect(reg.create('ghost-chase').gameId).toBe('ghost-chase');
    expect(reg.create('slime-volley').state().gameId).toBe('slime-volley');
    reg.dispose();
  });

  it('a Ghost Chase room uses the chase sim only and sends only chase:* game messages', () => {
    const { room } = playing(2);
    room.tick();
    room.tick();
    expect(sim.courts).toHaveLength(0);
    expect(sim.seeds).toHaveLength(0);
    expect(chase.tracks).toHaveLength(1);
    expect(chase.seeds).toHaveLength(1);
    const events = new Set(sink.sent.map((s) => s.event));
    expect(events.has('chase:layout') && events.has('chase:snap')).toBe(true);
    expect(events.has('game:layout') || events.has('game:snap') || events.has('game:events')).toBe(false);
    expect(room.simState).toBeNull();
    expect(room.currentCourt).toBeNull();
    expect(room.chaseState?.tick).toBe(2);
  });

  it('each room drops the other game\'s intents', () => {
    const { room, ids } = playing(2);
    room.input({ kind: 'flick', playerId: ids[0]!, touchX: 1, touchY: 1, vx: 1, vy: 1, renderTick: 0 });
    room.input({ kind: 'tap', playerId: ids[0]!, touchX: 1, touchY: 1, renderTick: 0 });
    room.tick();
    expect(chase.intents).toHaveLength(0);

    const sv = readyRoom(2, 'slime-volley');
    sv.room.start(sv.ids[0]!);
    for (const id of sv.ids) sv.room.placed(id);
    sv.room.input({ kind: 'jump', playerId: sv.ids[0]! });
    sv.room.tick();
    expect(sim.intents).toHaveLength(0);
    expect(chase.intents).toHaveLength(0);
  });
});

function seatOnly(room: Room, name: string): string {
  const r = room.join(name);
  if (!r.ok) throw new Error(r.error);
  return r.playerId;
}

describe('Ghost Chase lobby', () => {
  it('no teams, slots in join order, distinct friends in join order, recomputed after a leave', () => {
    const room = makeRoom('ghost-chase');
    const [a, b, c, d] = ['Ana', 'Ben', 'Cy', 'Dee'].map((n) => seatOnly(room, n));
    expect(room.state().players.map((p) => [p.name, p.team, p.slot, p.avatar])).toEqual([
      ['Ana', 0, 0, 'pip'],
      ['Ben', 0, 1, 'splash'],
      ['Cy', 0, 2, 'jam'],
      ['Dee', 0, 3, 'zest'],
    ]);
    room.leave(b!);
    expect(room.state().players.map((p) => [p.id, p.slot, p.avatar])).toEqual([
      [a, 0, 'pip'],
      [c, 1, 'splash'],
      [d, 2, 'jam'],
    ]);
    expect(room.join('Eve')).toMatchObject({ ok: true });
    expect(room.join('Fay')).toEqual({ ok: false, error: 'full' });
  });

  it('start checks: not_enough_players, not_host, not_all_ready, missing_device; no team rule', () => {
    const room = makeRoom('ghost-chase');
    const a = seatOnly(room, 'A');
    room.setDevice(a, PHONE);
    room.setReady(a, true);
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('not_enough_players');
    const b = seatOnly(room, 'B');
    expect(room.start(b)).toBe(false);
    expect(sink.last('error', b)?.code).toBe('not_host');
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('not_all_ready');
    room.setReady(b, true);
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('missing_device');
    room.setDevice(b, PHONE);
    room.disconnect(b);
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('player_disconnected');
  });

  it.each([2, 3, 4])('start builds a %i-phone track in join order and broadcasts chase:layout', (n) => {
    const { room, ids } = readyRoom(n);
    expect(room.start(ids[0]!)).toBe(true);
    expect(room.phase).toBe('arranging');
    const layout = sink.last('chase:layout', null);
    expect(chaseLayoutSchema.safeParse(layout).success).toBe(true);
    expect(layout?.track.rects.map((r) => r.playerId)).toEqual(ids);
    expect(layout?.track.rects.map((r) => r.x)).toEqual([0, 78, 161, 239].slice(0, n));
    expect(chase.tracks[0]?.gapMm).toBe(8);
    expect(room.currentTrack).toBe(chase.tracks[0]);
  });

  it('reports sim_error with the chase sim names and stays in the lobby', () => {
    const broken: ChaseSimApi = {
      ...createFakeChaseSim(),
      buildTrack: () => {
        throw new Error('nope');
      },
    };
    const { room, ids } = readyRoom(2, 'ghost-chase', broken);
    expect(room.start(ids[0]!)).toBe(false);
    expect(room.phase).toBe('lobby');
    expect(sink.last('error', ids[0])).toEqual({ code: 'sim_error', message: 'buildTrack: nope' });
  });

  it('rejects manual team switches with teams_auto', () => {
    const { room, ids } = readyRoom(2);
    expect(room.setTeam(ids[0]!, 1)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('teams_auto');
  });
});

describe('Ghost Chase run', () => {
  it('starts when every phone is placed; 60 steps and ~30 valid chase:snap per second', () => {
    const { room, ids } = readyRoom(3);
    room.start(ids[0]!);
    room.placed(ids[0]!);
    room.placed(ids[1]!);
    expect(room.phase).toBe('arranging');
    sink.clear();
    room.placed(ids[2]!);
    expect(room.phase).toBe('playing');
    expect(room.isLoopRunning).toBe(true);
    expect(sink.last('chase:snap', null)?.tick).toBe(0);
    sink.clear();
    time.advance(1000, 16);
    expect(room.chaseState?.tick).toBeGreaterThanOrEqual(59);
    expect(room.chaseState?.tick).toBeLessThanOrEqual(61);
    const snaps = sink.of('chase:snap');
    expect(snaps.length).toBeGreaterThanOrEqual(29);
    expect(snaps.length).toBeLessThanOrEqual(31);
    for (const s of snaps) expect(chaseSnapSchema.safeParse(s).success).toBe(true);
    const last = snaps.at(-1)!;
    expect(last.obstacles).toHaveLength(CHASE_LIMITS.maxObstacles);
    expect(last.obstacles.every((o) => o.x >= last.ghost.x - CHASE_LIMITS.obstaclesBehindMm)).toBe(true);
    expect(last.best).toBe(0);
    expect(room.currentTick()).toBe(room.chaseState?.tick);
  });

  it('maps jump/slide to intents with the bound player id and broadcasts chase:events', () => {
    const { room, ids } = playing(2);
    sink.clear();
    room.input({ kind: 'jump', playerId: ids[1]! });
    room.input({ kind: 'slide', playerId: ids[0]! });
    room.input({ kind: 'jump', playerId: 'stranger' });
    room.tick();
    expect(chase.intents).toEqual([
      { kind: 'jump', playerId: ids[1] },
      { kind: 'slide', playerId: ids[0] },
    ]);
    const ev = sink.last('chase:events', null);
    expect(chaseEventsSchema.safeParse(ev).success).toBe(true);
    expect(ev?.events.map((e) => e.type)).toEqual(['jump', 'slide']);
    expect(ev?.tick).toBe(1);
  });

  it('ignores input outside play and while paused', () => {
    const { room, ids } = readyRoom(2);
    room.input({ kind: 'jump', playerId: ids[0]! });
    room.start(ids[0]!);
    room.input({ kind: 'jump', playerId: ids[0]! });
    for (const id of ids) room.placed(id);
    room.disconnect(ids[1]!);
    room.input({ kind: 'jump', playerId: ids[0]! });
    room.tick();
    expect(chase.intents).toHaveLength(0);
  });

  it('runEnd → results with a final snap and the room best; rematch restarts at tick 0 keeping the best; Back to Lobby resets the best', () => {
    chase.runEndAtTick = 30;
    const { room, ids } = playing(2);
    for (let i = 0; i < 30; i++) room.tick();
    // Lag compensation holds the run end (crash/runEnd and broadcast snapshots) for 9 ticks = 150 ms.
    expect(room.phase).toBe('playing');
    sink.clear();
    for (let i = 0; i < CHASE_LIMITS.rewindMaxTicks - 1; i++) room.tick();
    expect(room.phase).toBe('playing');
    expect(sink.of('chase:snap')).toHaveLength(0);
    expect(sink.of('chase:events')).toHaveLength(0);
    room.tick();
    expect(room.phase).toBe('results');
    expect(room.isLoopRunning).toBe(false);
    const final = sink.last('chase:snap', null)!;
    expect(final).toMatchObject({ phase: 'over', tick: 30, distance: 30, best: 30, crashedInto: 1 });
    expect(sink.last('chase:events', null)?.events.map((e) => e.type)).toEqual(['crash', 'runEnd']);
    expect(sink.last('room:state', null)?.phase).toBe('results');
    expect(room.best).toBe(30);

    // A tick after the end does nothing.
    sink.clear();
    room.tick();
    expect(sink.of('chase:snap')).toHaveLength(0);

    room.rematch(ids[0]!);
    expect(room.phase).toBe('results');
    expect(room.state().rematchVotes).toEqual([ids[0]]);
    chase.runEndAtTick = 10;
    room.rematch(ids[1]!);
    expect(room.phase).toBe('playing');
    expect(room.chaseState?.tick).toBe(0);
    expect(chase.seeds).toHaveLength(2);
    expect(sink.last('chase:snap', null)).toMatchObject({ tick: 0, best: 30 });
    for (let i = 0; i < 10 + CHASE_LIMITS.rewindMaxTicks; i++) room.tick();
    expect(room.phase).toBe('results');
    expect(sink.last('chase:snap', null)).toMatchObject({ distance: 10, best: 30 });

    expect(room.backToLobby(ids[1]!)).toBe(true);
    const st = room.state();
    expect(st.phase).toBe('lobby');
    expect(st.players.every((p) => !p.ready && !p.placed)).toBe(true);
    expect(room.chaseState).toBeNull();
    expect(room.currentTrack).toBeNull();
    expect(room.best).toBe(0);

    // From the lobby: a new track and a fresh best (a shorter run than before becomes the best).
    chase.runEndAtTick = 20;
    for (const id of ids) room.setReady(id, true);
    expect(room.start(ids[0]!)).toBe(true);
    for (const id of ids) room.placed(id);
    expect(sink.last('chase:snap', null)).toMatchObject({ tick: 0, best: 0 });
    for (let i = 0; i < 20 + CHASE_LIMITS.rewindMaxTicks; i++) room.tick();
    expect(sink.last('chase:snap', null)).toMatchObject({ distance: 20, best: 20 });
  });

  it('pauses on disconnect, catches the player up on reconnect (layout + snap) and resumes', () => {
    const { room, ids, tokens } = playing(3);
    const c = ids[2]!;
    room.tick();
    sink.clear();
    room.disconnect(c);
    expect(room.chaseState?.paused).toBe(true);
    expect(sink.last('game:paused')).toEqual({ paused: true, waitingFor: [c], secondsLeft: 30 });
    const pausedAt = room.chaseState?.tick;
    time.advance(5000);
    expect(room.chaseState?.tick).toBe(pausedAt);
    expect(sink.last('game:paused')?.secondsLeft).toBe(25);

    expect(room.join('C', tokens.get(c))).toMatchObject({ ok: true, playerId: c, reclaimed: true });
    sink.clear();
    room.announce(c);
    expect(room.chaseState?.paused).toBe(false);
    expect(sink.last('game:paused')).toEqual({ paused: false, waitingFor: [], secondsLeft: 0 });
    expect(sink.last('chase:layout', c)?.track.rects.map((r) => r.playerId)).toEqual(ids);
    expect(sink.last('chase:snap', c)).toMatchObject({ tick: pausedAt, paused: false });
    expect(room.state().players.find((p) => p.id === c)).toMatchObject({ slot: 2, avatar: 'jam', connected: true });
  });

  it('a seat not reclaimed in 30 s sends the room to the lobby', () => {
    const { room, ids } = playing(2);
    room.disconnect(ids[1]!);
    time.advance(HOLD);
    expect(room.phase).toBe('lobby');
    expect(room.chaseState).toBeNull();
    expect(room.isLoopRunning).toBe(false);
  });

  it('rejects a late join with in_game and a leave mid-run returns everyone to the lobby', () => {
    const { room, ids } = playing(3);
    expect(room.join('Late')).toEqual({ ok: false, error: 'in_game' });
    room.leave(ids[1]!);
    expect(room.phase).toBe('lobby');
    expect(room.isLoopRunning).toBe(false);
    expect(room.state().players.map((p) => [p.slot, p.avatar])).toEqual([
      [0, 'pip'],
      [1, 'splash'],
    ]);
  });

  it('Back to Lobby from arranging works, and is rejected while playing', () => {
    const { room, ids } = readyRoom(2);
    room.start(ids[0]!);
    expect(room.backToLobby(ids[1]!)).toBe(true);
    expect(room.phase).toBe('lobby');
    for (const id of ids) room.setReady(id, true);
    room.start(ids[0]!);
    for (const id of ids) room.placed(id);
    expect(room.backToLobby(ids[0]!)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('wrong_phase');
  });
});
