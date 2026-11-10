import { beforeEach, describe, expect, it } from 'vitest';
import {
  BASH_LIMITS,
  bashEventsSchema,
  bashLayoutSchema,
  bashSnapSchema,
  carColourForSlot,
  roomStateSchema,
  type DeviceInfo,
} from '@mobop/protocol';
import type { BashEvent } from '@mobop/bash-sim';
import { cryptoRandom, silentLogger, type BashSimApi } from '../src/deps.js';
import { createBumperBashDriver } from '../src/bumper-bash-driver.js';
import { Room, type BashOverrides } from '../src/room.js';
import { RoomRegistry } from '../src/room-registry.js';
import { createFakeBashSim, type FakeBashSim } from './helpers/fake-bash-sim.js';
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
let bash: FakeBashSim;

function makeRoom(bashSim: BashSimApi = bash, overrides?: BashOverrides): Room {
  return new Room(
    'ABCD',
    {
      sim,
      chaseSim: chase,
      bashSim,
      ...(overrides ? { bash: overrides } : {}),
      now: time.now,
      serverTime: time.now,
      timers: time,
      random: cryptoRandom,
      log: silentLogger,
      sink,
      holdMs: HOLD,
      gapMm: 8,
    },
    'bumper-bash',
  );
}

function seatOnly(room: Room, name: string): string {
  const r = room.join(name);
  if (!r.ok) throw new Error(r.error);
  room.announce(r.playerId);
  return r.playerId;
}

function readyRoom(n: number, bashSim?: BashSimApi, overrides?: BashOverrides) {
  const room = makeRoom(bashSim, overrides);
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

function playing(n: number, overrides?: BashOverrides) {
  const ctx = readyRoom(n, undefined, overrides);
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
  bash = createFakeBashSim();
});

describe('driver selection', () => {
  it('the registry creates Bumper Bash rooms; room:state carries the game id', () => {
    const reg = new RoomRegistry({
      sim,
      chaseSim: chase,
      bashSim: bash,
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
    const room = reg.create('bumper-bash');
    expect(room.gameId).toBe('bumper-bash');
    room.announce(seatOnly(room, 'A'));
    expect(sink.last('room:state')?.gameId).toBe('bumper-bash');
    expect(roomStateSchema.safeParse(sink.last('room:state')).success).toBe(true);
    reg.dispose();
  });

  it('a Bumper Bash room uses the bash sim only and sends only bash:* game messages', () => {
    const { room } = playing(2);
    room.tick();
    room.tick();
    expect(sim.courts).toHaveLength(0);
    expect(chase.tracks).toHaveLength(0);
    expect(bash.arenas).toHaveLength(1);
    expect(bash.seeds).toHaveLength(1);
    const events = new Set(sink.sent.map((s) => s.event));
    expect(events.has('bash:layout') && events.has('bash:snap')).toBe(true);
    for (const other of ['game:layout', 'game:snap', 'game:events', 'chase:layout', 'chase:snap', 'chase:events'] as const) {
      expect(events.has(other)).toBe(false);
    }
    expect(room.simState).toBeNull();
    expect(room.chaseState).toBeNull();
    expect(room.currentTrack).toBeNull();
    expect(room.bashState?.tick).toBe(2);
    expect(room.currentArena).toBe(bash.arenas[0]);
  });

  it("drops the other games' intents; other rooms drop drive", () => {
    const { room, ids } = playing(2);
    room.input({ kind: 'flick', playerId: ids[0]!, touchX: 1, touchY: 1, vx: 1, vy: 1, renderTick: 0 });
    room.input({ kind: 'tap', playerId: ids[0]!, touchX: 1, touchY: 1, renderTick: 0 });
    room.input({ kind: 'jump', playerId: ids[0]! });
    room.input({ kind: 'slide', playerId: ids[0]! });
    room.tick();
    expect(bash.intents).toHaveLength(0);
    expect(chase.intents).toHaveLength(0);
    expect(sim.intents).toHaveLength(0);

    for (const gameId of ['slime-volley', 'ghost-chase'] as const) {
      const other = new Room(
        'WXYZ',
        {
          sim,
          chaseSim: chase,
          bashSim: bash,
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
      const a = seatOnly(other, 'A');
      const b = seatOnly(other, 'B');
      for (const id of [a, b]) {
        other.setDevice(id, PHONE);
        other.setReady(id, true);
      }
      expect(other.start(a)).toBe(true);
      other.placed(a);
      other.placed(b);
      other.input({ kind: 'drive', playerId: a, vx: 100, vy: 0 });
      other.tick();
      other.dispose();
    }
    expect(bash.intents).toHaveLength(0);
    expect(sim.intents).toHaveLength(0);
    expect(chase.intents).toHaveLength(0);
  });
});

describe('Bumper Bash lobby', () => {
  it('no teams, slots in join order, friend avatars in join order, colour = carColourForSlot(slot)', () => {
    const room = makeRoom();
    const [a, b, c, d] = ['Ana', 'Ben', 'Cy', 'Dee'].map((n) => seatOnly(room, n));
    expect(room.state().players.map((p) => [p.name, p.team, p.slot, p.avatar, carColourForSlot(p.slot)])).toEqual([
      ['Ana', 0, 0, 'pip', 'red'],
      ['Ben', 0, 1, 'splash', 'blue'],
      ['Cy', 0, 2, 'jam', 'green'],
      ['Dee', 0, 3, 'zest', 'orange'],
    ]);
    room.leave(b!);
    // Seats close up after a leave in the lobby: Cy moves to slot 1 and becomes blue.
    expect(room.state().players.map((p) => [p.id, p.slot, p.avatar, carColourForSlot(p.slot)])).toEqual([
      [a, 0, 'pip', 'red'],
      [c, 1, 'splash', 'blue'],
      [d, 2, 'jam', 'green'],
    ]);
    expect(room.join('Eve')).toMatchObject({ ok: true });
    expect(room.join('Fay')).toEqual({ ok: false, error: 'full' });
  });

  it('start checks: not_enough_players, not_host, not_all_ready, missing_device, player_disconnected; no team rule', () => {
    const room = makeRoom();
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
    expect(bash.arenas).toHaveLength(0);
  });

  it.each([2, 3, 4])('start builds a %i-phone arena in join order and broadcasts bash:layout', (n) => {
    const { room, ids } = readyRoom(n);
    expect(room.start(ids[0]!)).toBe(true);
    expect(room.phase).toBe('arranging');
    const layout = sink.last('bash:layout', null);
    expect(bashLayoutSchema.safeParse(layout).success).toBe(true);
    expect(layout?.arena.rects.map((r) => r.playerId)).toEqual(ids);
    expect(layout?.arena.rects.map((r) => r.x)).toEqual([0, 78, 161, 239].slice(0, n));
    expect(bash.arenas[0]?.gapMm).toBe(8);
    expect(room.bashState).toBeNull();
  });

  it('reports sim_error with the bash sim names and stays in the lobby', () => {
    const broken: BashSimApi = {
      ...createFakeBashSim(),
      buildArena: () => {
        throw new Error('nope');
      },
    };
    const { room, ids } = readyRoom(2, broken);
    expect(room.start(ids[0]!)).toBe(false);
    expect(room.phase).toBe('lobby');
    expect(sink.last('error', ids[0])).toEqual({ code: 'sim_error', message: 'buildArena: nope' });
  });

  it('a createMatch failure goes back to the lobby with sim_error', () => {
    const broken: BashSimApi = {
      ...createFakeBashSim(),
      createMatch: () => {
        throw new Error('bad arena');
      },
    };
    const { room, ids } = readyRoom(2, broken);
    expect(room.start(ids[0]!)).toBe(true);
    room.placed(ids[0]!);
    room.placed(ids[1]!);
    expect(room.phase).toBe('lobby');
    expect(sink.last('error', null)).toEqual({ code: 'sim_error', message: 'createMatch: bad arena' });
  });

  it('rejects manual team switches with teams_auto', () => {
    const { room, ids } = readyRoom(2);
    expect(room.setTeam(ids[0]!, 1)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('teams_auto');
  });
});

describe('Bumper Bash match', () => {
  it('placed → createMatch with seat colours and the seed; 60 steps and ~30 valid bash:snap per second', () => {
    const { room, ids } = readyRoom(4);
    room.start(ids[0]!);
    for (const id of ids.slice(0, 3)) room.placed(id);
    expect(room.phase).toBe('arranging');
    sink.clear();
    room.placed(ids[3]!);
    expect(room.phase).toBe('playing');
    expect(room.isLoopRunning).toBe(true);
    expect(bash.matches[0]?.players).toEqual(ids.map((playerId, i) => ({ playerId, colour: carColourForSlot(i) })));
    expect(bash.matches[0]?.players.map((p) => p.colour)).toEqual(['red', 'blue', 'green', 'orange']);
    expect(bash.matches[0]?.opts).toEqual({ seed: bash.seeds[0] });
    const first = sink.last('bash:snap', null);
    expect(first?.tick).toBe(0);
    expect(first?.cars.map((c) => [c.playerId, c.colour, c.slot, c.protected])).toEqual(
      ids.map((id, i) => [id, carColourForSlot(i), i, true]),
    );
    sink.clear();
    time.advance(1000, 16);
    expect(room.bashState?.tick).toBeGreaterThanOrEqual(59);
    expect(room.bashState?.tick).toBeLessThanOrEqual(61);
    const snaps = sink.of('bash:snap');
    expect(snaps.length).toBeGreaterThanOrEqual(29);
    expect(snaps.length).toBeLessThanOrEqual(31);
    for (const s of snaps) expect(bashSnapSchema.safeParse(s).success).toBe(true);
    // Spawn protection ends at the fake's tick 90.
    expect(snaps.at(-1)?.cars.every((c) => c.protected)).toBe(true);
    time.advance(600, 16);
    expect(sink.last('bash:snap')?.cars.every((c) => !c.protected)).toBe(true);
    expect(room.currentTick()).toBe(room.bashState?.tick);
  });

  it('passes BashOverrides (match seconds, lives) to createMatch', () => {
    playing(2, { matchSeconds: 20, lives: 3 });
    expect(bash.matches[0]?.opts).toMatchObject({ matchSeconds: 20, lives: 3 });
    expect(sink.last('bash:snap', null)).toMatchObject({ clockTicks: 1200 });
    expect(sink.last('bash:snap', null)?.cars.every((c) => c.lives === 3)).toBe(true);
  });

  it('maps drive to intents with the bound player id only and broadcasts bash:events', () => {
    const { room, ids } = playing(3);
    sink.clear();
    room.input({ kind: 'drive', playerId: ids[1]!, vx: 300, vy: -100 });
    room.input({ kind: 'drive', playerId: ids[0]!, vx: -50, vy: 20 });
    room.input({ kind: 'drive', playerId: 'stranger', vx: 1, vy: 1 });
    room.tick();
    expect(bash.intents).toEqual([
      { kind: 'drive', playerId: ids[1], vx: 300, vy: -100 },
      { kind: 'drive', playerId: ids[0], vx: -50, vy: 20 },
    ]);
    const ev = sink.last('bash:events', null);
    expect(bashEventsSchema.safeParse(ev).success).toBe(true);
    expect(ev).toEqual({
      tick: 1,
      events: [
        { type: 'drive', playerId: ids[1], vx: 300, vy: -100 },
        { type: 'drive', playerId: ids[0], vx: -50, vy: 20 },
      ],
    });
  });

  it('splits a step with more than maxEvents events into several bash:events messages', () => {
    const many: BashEvent[] = Array.from({ length: BASH_LIMITS.maxEvents + 3 }, () => ({ type: 'go' }));
    const noisy: BashSimApi = {
      ...bash,
      step: (s, i) => ({ ...bash.step(s, i), events: many }),
    };
    const { room, ids } = readyRoom(2, noisy);
    room.start(ids[0]!);
    for (const id of ids) room.placed(id);
    sink.clear();
    room.tick();
    const msgs = sink.of('bash:events');
    expect(msgs.map((m) => m.events.length)).toEqual([BASH_LIMITS.maxEvents, 3]);
    for (const m of msgs) expect(bashEventsSchema.safeParse(m).success).toBe(true);
  });

  it('ignores input outside play and while paused; caps the queue at 64 intents per step', () => {
    const { room, ids } = readyRoom(2);
    room.input({ kind: 'drive', playerId: ids[0]!, vx: 1, vy: 1 });
    room.start(ids[0]!);
    room.input({ kind: 'drive', playerId: ids[0]!, vx: 1, vy: 1 });
    for (const id of ids) room.placed(id);
    room.disconnect(ids[1]!);
    room.input({ kind: 'drive', playerId: ids[0]!, vx: 1, vy: 1 });
    room.tick();
    expect(bash.intents).toHaveLength(0);

    const p = playing(2);
    for (let i = 0; i < 100; i++) p.room.input({ kind: 'drive', playerId: p.ids[0]!, vx: i, vy: 0 });
    p.room.tick();
    expect(bash.intents).toHaveLength(64);
  });

  it('matchEnd → results with one final snap; rematch restarts at tick 0 with a new seed; Back to Lobby clears the arena', () => {
    bash.matchEndAtTick = 30;
    const { room, ids } = playing(2);
    for (let i = 0; i < 29; i++) room.tick();
    expect(room.phase).toBe('playing');
    sink.clear();
    room.tick();
    // No lag compensation: the end goes out on the step itself.
    expect(room.phase).toBe('results');
    expect(room.isLoopRunning).toBe(false);
    const snaps = sink.of('bash:snap');
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ phase: 'over', tick: 30, winner: ids[0], ranking: ids });
    expect(sink.last('bash:events', null)?.events.map((e) => e.type)).toEqual(['out', 'matchEnd']);
    expect(sink.last('room:state', null)?.phase).toBe('results');
    // Order on the wire: events, final snapshot, then the results room:state.
    const order = sink.sent.map((s) => s.event);
    expect(order.indexOf('bash:events')).toBeLessThan(order.indexOf('bash:snap'));
    expect(order.indexOf('bash:snap')).toBeLessThan(order.indexOf('room:state'));

    sink.clear();
    room.tick();
    expect(sink.sent).toHaveLength(0);
    room.input({ kind: 'drive', playerId: ids[0]!, vx: 1, vy: 1 });

    room.rematch(ids[0]!);
    expect(room.phase).toBe('results');
    expect(room.state().rematchVotes).toEqual([ids[0]]);
    bash.matchEndAtTick = 10;
    room.rematch(ids[1]!);
    expect(room.phase).toBe('playing');
    expect(room.bashState?.tick).toBe(0);
    expect(bash.seeds).toHaveLength(2);
    expect(bash.arenas).toHaveLength(1); // same arena, new match
    expect(sink.last('bash:snap', null)).toMatchObject({ tick: 0, phase: 'countdown', winner: null, ranking: [] });
    room.tick();
    expect(bash.intents).toHaveLength(0); // the drive sent at results never reaches the new match
    for (let i = 0; i < 9; i++) room.tick();
    expect(room.phase).toBe('results');

    expect(room.backToLobby(ids[1]!)).toBe(true);
    const st = room.state();
    expect(st.phase).toBe('lobby');
    expect(st.players.every((p) => !p.ready && !p.placed)).toBe(true);
    expect(room.bashState).toBeNull();
    expect(room.currentArena).toBeNull();
  });

  it('pauses on disconnect (setPaused), catches the player up on reconnect (layout + snap) and resumes', () => {
    const { room, ids, tokens } = playing(3);
    const c = ids[2]!;
    room.tick();
    sink.clear();
    room.disconnect(c);
    expect(room.bashState?.paused).toBe(true);
    expect(sink.last('game:paused')).toEqual({ paused: true, waitingFor: [c], secondsLeft: 30 });
    const pausedAt = room.bashState?.tick;
    time.advance(5000);
    expect(room.bashState?.tick).toBe(pausedAt);
    expect(sink.last('game:paused')?.secondsLeft).toBe(25);
    expect(sink.last('bash:snap')?.paused).toBe(true);

    expect(room.join('C', tokens.get(c))).toMatchObject({ ok: true, playerId: c, reclaimed: true });
    sink.clear();
    room.announce(c);
    expect(room.bashState?.paused).toBe(false);
    expect(sink.last('game:paused')).toEqual({ paused: false, waitingFor: [], secondsLeft: 0 });
    expect(sink.last('bash:layout', c)?.arena.rects.map((r) => r.playerId)).toEqual(ids);
    expect(sink.last('bash:snap', c)).toMatchObject({ tick: pausedAt, paused: false });
    expect(sink.last('bash:snap', c)?.cars[2]).toMatchObject({ playerId: c, colour: 'green', slot: 2 });
    expect(room.state().players.find((p) => p.id === c)).toMatchObject({ slot: 2, avatar: 'jam', connected: true });
  });

  it('a reconnect during arranging gets bash:layout', () => {
    const { room, ids, tokens } = readyRoom(2);
    room.start(ids[0]!);
    room.disconnect(ids[1]!);
    room.join('P1', tokens.get(ids[1]!));
    sink.clear();
    room.announce(ids[1]!);
    expect(sink.last('bash:layout', ids[1])?.arena.rects).toHaveLength(2);
    expect(sink.of('bash:snap')).toHaveLength(0);
  });

  it('a seat not reclaimed in 30 s sends the room to the lobby', () => {
    const { room, ids } = playing(2);
    room.disconnect(ids[1]!);
    time.advance(HOLD);
    expect(room.phase).toBe('lobby');
    expect(room.bashState).toBeNull();
    expect(room.isLoopRunning).toBe(false);
  });

  it('rejects a late join with in_game and a leave mid-match returns everyone to the lobby', () => {
    const { room, ids } = playing(3);
    expect(room.join('Late')).toEqual({ ok: false, error: 'in_game' });
    room.leave(ids[1]!);
    expect(room.phase).toBe('lobby');
    expect(room.isLoopRunning).toBe(false);
    expect(room.currentArena).toBeNull();
    expect(room.state().players.map((p) => [p.slot, p.avatar, carColourForSlot(p.slot)])).toEqual([
      [0, 'pip', 'red'],
      [1, 'splash', 'blue'],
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

describe('createBumperBashDriver', () => {
  it('accepts only drive intents and has no lag compensation', () => {
    const d = createBumperBashDriver(bash);
    expect(d.accepts({ kind: 'drive', playerId: 'p', vx: 0, vy: 0 })).toBe(true);
    expect(d.accepts({ kind: 'jump', playerId: 'p' })).toBe(false);
    expect(d.accepts({ kind: 'tap', playerId: 'p', touchX: 0, touchY: 0, renderTick: 0 })).toBe(false);
    expect(d.lagComp).toBeUndefined();
    expect(d.finalScore(bash.createMatch(bash.buildArena([{ playerId: 'a', widthMm: 70, heightMm: 150 }]), [], { seed: 1 }))).toBeNull();
  });
});
