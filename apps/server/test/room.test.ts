import { beforeEach, describe, expect, it } from 'vitest';
import { ROOM_CODE_REGEX, gameSnapSchema, type DeviceInfo } from '@mobop/protocol';
import { cryptoRandom, silentLogger, type SimApi } from '../src/deps.js';
import { Room } from '../src/room.js';
import { RoomRegistry, randomRoomCode } from '../src/room-registry.js';
import { createFakeSim, type FakeSim } from './helpers/fake-sim.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';

const HOLD = 30_000;
const PHONE: DeviceInfo = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

let time: ManualTime;
let sink: RecordingSink;
let sim: FakeSim;

function makeRoom(simApi: SimApi = sim): Room {
  return new Room('ABCD', {
    sim: simApi,
    now: time.now,
    serverTime: time.now,
    timers: time,
    random: cryptoRandom,
    log: silentLogger,
    sink,
    holdMs: HOLD,
    gapMm: 8,
  });
}

function seat(room: Room, name: string): string {
  const r = room.join(name);
  if (!r.ok) throw new Error(`join failed: ${r.error}`);
  room.announce(r.playerId);
  return r.playerId;
}

/** n players, all with devices and ready. */
function readyRoom(n: number, simApi?: SimApi): { room: Room; ids: string[]; tokens: Map<string, string> } {
  const room = makeRoom(simApi);
  const ids: string[] = [];
  const tokens = new Map<string, string>();
  for (let i = 0; i < n; i++) {
    const r = room.join(`P${i}`);
    if (!r.ok) throw new Error('join');
    ids.push(r.playerId);
    tokens.set(r.playerId, r.seatToken);
  }
  for (const id of ids) {
    room.setDevice(id, PHONE);
    room.setReady(id, true);
  }
  return { room, ids, tokens };
}

function playing(n: number) {
  const ctx = readyRoom(n);
  const host = ctx.ids[0]!;
  expect(ctx.room.start(host)).toBe(true);
  for (const id of ctx.ids) ctx.room.placed(id);
  expect(ctx.room.phase).toBe('playing');
  return ctx;
}

beforeEach(() => {
  time = new ManualTime();
  sink = new RecordingSink();
  sim = createFakeSim();
});

describe('joining', () => {
  it('assigns avatars in join order, 2v2 teams by join order, coral slots first, creator is host', () => {
    const room = makeRoom();
    const [a, b, c, d] = ['Ana', 'Ben', 'Cy', 'Dee'].map((n) => seat(room, n));
    const st = room.state();
    expect(st.hostId).toBe(a);
    expect(st.players.map((p) => [p.name, p.avatar, p.team, p.slot])).toEqual([
      ['Ana', 'pip', 0, 0],
      ['Ben', 'zest', 0, 1],
      ['Cy', 'splash', 1, 2],
      ['Dee', 'jam', 1, 3],
    ]);
    expect(new Set([a, b, c, d]).size).toBe(4);
    expect(sink.last('room:state')?.players).toHaveLength(4);
  });

  it('recomputes automatic teams on every join: 1 → C, 2 → C|Y, 3 → C|YY, 4 → CC|YY', () => {
    const room = makeRoom();
    const teamsAndSlots = () => room.state().players.map((p) => [p.team, p.slot]);
    seat(room, 'A');
    expect(teamsAndSlots()).toEqual([[0, 0]]);
    seat(room, 'B');
    expect(teamsAndSlots()).toEqual([
      [0, 0],
      [1, 1],
    ]);
    seat(room, 'C');
    expect(teamsAndSlots()).toEqual([
      [0, 0],
      [1, 1],
      [1, 2],
    ]);
    seat(room, 'D');
    expect(teamsAndSlots()).toEqual([
      [0, 0],
      [0, 1],
      [1, 2],
      [1, 3],
    ]);
    // Every change is broadcast with the new teams.
    expect(sink.last('room:state')?.players.map((p) => p.team)).toEqual([0, 0, 1, 1]);
  });

  it('recomputes teams when a player leaves or a lobby seat expires', () => {
    const room = makeRoom();
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => seat(room, n));
    room.leave(b!); // 4 → 3: A coral, C and D cyan
    expect(room.state().players.map((p) => [p.id, p.team, p.slot])).toEqual([
      [a, 0, 0],
      [c, 1, 1],
      [d, 1, 2],
    ]);
    expect(sink.last('room:state')?.players.map((p) => p.team)).toEqual([0, 1, 1]);
    room.disconnect(a!); // host leaves by timeout: C becomes host and Coral (1v1)
    time.advance(HOLD);
    expect(room.state().hostId).toBe(c);
    expect(room.state().players.map((p) => [p.id, p.team, p.slot])).toEqual([
      [c, 0, 0],
      [d, 1, 1],
    ]);
  });

  it('a disconnected (held) lobby seat keeps its team until it expires', () => {
    const room = makeRoom();
    const [, b] = ['A', 'B', 'C'].map((n) => seat(room, n));
    room.disconnect(b!);
    expect(room.state().players.map((p) => p.team)).toEqual([0, 1, 1]);
  });

  it('rejects manual team switches with teams_auto in every phase', () => {
    const { room, ids } = readyRoom(2);
    expect(room.setTeam(ids[1]!, 0)).toBe(false);
    expect(sink.last('error', ids[1])?.code).toBe('teams_auto');
    expect(room.state().players.map((p) => p.team)).toEqual([0, 1]);
    room.start(ids[0]!);
    expect(room.setTeam(ids[0]!, 1)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('teams_auto');
    expect(room.setTeam('nobody', 1)).toBe(false);
  });

  it('rejects a 5th player with full', () => {
    const room = makeRoom();
    for (let i = 0; i < 4; i++) seat(room, `P${i}`);
    expect(room.join('Eve')).toEqual({ ok: false, error: 'full' });
  });

  it('issues 128-bit hex seat tokens', () => {
    const r = makeRoom().join('Ana');
    expect(r.ok && r.seatToken).toMatch(/^[0-9a-f]{32}$/);
  });

  it('reuses a freed avatar and rebalances teams', () => {
    const room = makeRoom();
    const [, b] = ['A', 'B', 'C'].map((n) => seat(room, n));
    room.leave(b!);
    const e = seat(room, 'E');
    const p = room.state().players.find((x) => x.id === e)!;
    // Avatars follow the team (Coral: pip, zest; Cyan: splash, jam): E is the second Cyan player.
    expect(p.avatar).toBe('jam');
    // A, C, E: 1v2 by join order, E joined last.
    expect(room.state().players.map((x) => x.team)).toEqual([0, 1, 1]);
    expect(p.team).toBe(1);
  });

  it('rejects joins while in a game without a valid seat token', () => {
    const { room } = playing(2);
    expect(room.join('Late')).toEqual({ ok: false, error: 'in_game' });
    expect(room.join('Late', 'f'.repeat(32))).toEqual({ ok: false, error: 'in_game' });
  });
});

describe('host', () => {
  it('migrates to the next connected player when the host leaves', () => {
    const room = makeRoom();
    const [a, b] = ['A', 'B', 'C'].map((n) => seat(room, n));
    room.leave(a!);
    expect(room.state().hostId).toBe(b);
  });

  it('migrates when the host disconnects', () => {
    const room = makeRoom();
    const [a, b] = ['A', 'B'].map((n) => seat(room, n));
    room.disconnect(a!);
    expect(room.state().hostId).toBe(b);
  });
});

describe('start', () => {
  it('validates host, player count, readiness and devices', () => {
    const room = makeRoom();
    const a = seat(room, 'A');
    room.setDevice(a, PHONE);
    room.setReady(a, true);
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('not_enough_players');

    const b = seat(room, 'B');
    expect(room.start(b)).toBe(false);
    expect(sink.last('error', b)?.code).toBe('not_host');

    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('not_all_ready');

    room.setReady(b, true);
    expect(room.start(a)).toBe(false);
    expect(sink.last('error', a)?.code).toBe('missing_device');

    room.setDevice(b, PHONE);
    expect(room.start(a)).toBe(true);
    expect(room.phase).toBe('arranging');
  });

  it.each([
    [2, [0, 1]],
    [3, [0, 1, 1]],
    [4, [0, 0, 1, 1]],
  ])('builds the %i-phone court in join order with teams %j and broadcasts the layout', (n, teams) => {
    const { room, ids } = readyRoom(n);
    room.start(ids[0]!);
    const layout = sink.last('game:layout', null);
    expect(layout?.court.rects.map((r) => r.playerId)).toEqual(ids);
    expect(layout?.court.rects.map((r) => r.team)).toEqual(teams);
    expect(layout?.court.rects.map((r) => r.x)).toEqual([0, 78, 156, 234].slice(0, n));
    expect(room.state().players.map((p) => p.slot)).toEqual(ids.map((_, i) => i));
  });

  it('stays in the lobby and reports sim_error when the sim throws', () => {
    const broken: SimApi = {
      ...createFakeSim(),
      buildCourt: () => {
        throw new Error('buildCourt: not implemented');
      },
    };
    const { room, ids } = readyRoom(2, broken);
    expect(room.start(ids[0]!)).toBe(false);
    expect(room.phase).toBe('lobby');
    expect(sink.last('error', ids[0])).toEqual({ code: 'sim_error', message: 'buildCourt: buildCourt: not implemented' });
  });
});

describe('arranging and playing', () => {
  it('starts the match only when every phone is placed', () => {
    const { room, ids } = readyRoom(3);
    room.start(ids[0]!);
    room.placed(ids[0]!);
    room.placed(ids[1]!);
    expect(room.phase).toBe('arranging');
    expect(room.state().players.filter((p) => p.placed)).toHaveLength(2);
    room.placed(ids[2]!);
    expect(room.phase).toBe('playing');
    expect(room.isLoopRunning).toBe(true);
    expect(sim.seeds).toHaveLength(1);
  });

  it('runs 60 ticks and 30 snapshots per second, even with coarse 16 ms timer wakes', () => {
    const { room } = playing(2);
    sink.clear();
    time.advance(1000, 16);
    expect(room.simState?.tick).toBeGreaterThanOrEqual(59);
    expect(room.simState?.tick).toBeLessThanOrEqual(61);
    const snaps = sink.of('game:snap');
    expect(snaps.length).toBeGreaterThanOrEqual(29);
    expect(snaps.length).toBeLessThanOrEqual(31);
    expect(snaps.every((s, i) => i === 0 || s.tick > snaps[i - 1]!.tick)).toBe(true);
  });

  it('does not fast-forward after a long stall', () => {
    const { room } = playing(2);
    time.advance(5000, 5000);
    expect(room.simState?.tick).toBeLessThanOrEqual(10);
  });

  it('tags intents with the server-side player id and broadcasts events immediately', () => {
    const { room, ids } = playing(2);
    sink.clear();
    room.input({ kind: 'flick', playerId: ids[1]!, touchX: 1, touchY: 2, vx: 3, vy: 4, renderTick: 0 });
    room.tick();
    expect(sim.intents.map((i) => i.playerId)).toEqual([ids[1]]);
    const ev = sink.last('game:events');
    expect(ev?.events[0]).toMatchObject({ type: 'hit', playerId: ids[1] });
  });

  it('snapshots carry every slime (with swinging) and the ball angle, and validate against the protocol', () => {
    const { room, ids } = playing(3);
    sink.clear();
    room.input({ kind: 'flick', playerId: ids[2]!, touchX: 1, touchY: 2, vx: 300, vy: -400, renderTick: 0 });
    room.tick();
    room.tick();
    const snap = sink.last('game:snap');
    expect(snap).toBeDefined();
    expect(gameSnapSchema.safeParse(snap).success).toBe(true);
    expect(snap?.ballAngle).toBeCloseTo(0.2);
    expect(snap?.players.map((p) => [p.id, p.team, p.swinging])).toEqual([
      [ids[0], 0, false],
      [ids[1], 1, false],
      [ids[2], 1, true],
    ]);
    expect(snap?.players[0]).not.toHaveProperty('swingUntil');
    // The swing ends at its swingUntil tick.
    for (let i = 0; i < 24; i++) room.tick();
    expect(sink.last('game:snap')?.players[2]?.swinging).toBe(false);
  });

  it('ignores input from unknown players and outside play', () => {
    const { room, ids } = readyRoom(2);
    room.input({ kind: 'tap', playerId: ids[0]!, touchX: 1, touchY: 1, renderTick: 0 });
    room.tick();
    expect(sim.intents).toHaveLength(0);
  });

  it('goes to results on matchEnd and rematches with a fresh match once every connected player votes', () => {
    sim.matchEndAtTick = 5;
    const { room, ids } = playing(2);
    for (let i = 0; i < 5; i++) room.tick();
    expect(room.phase).toBe('results');
    expect(room.isLoopRunning).toBe(false);
    room.rematch(ids[0]!);
    expect(room.phase).toBe('results');
    expect(room.state().rematchVotes).toEqual([ids[0]]);
    sim.matchEndAtTick = Infinity;
    room.rematch(ids[1]!);
    expect(room.phase).toBe('playing');
    expect(room.simState?.tick).toBe(0);
    expect(sim.seeds).toHaveLength(2);
    expect(room.state().players.map((p) => p.team)).toEqual([0, 1]);
  });

  it('Back to Lobby from results sends the whole room to the lobby, clears ready/placed, keeps seats and teams', () => {
    sim.matchEndAtTick = 3;
    const { room, ids } = playing(3);
    const before = room.state().players.map((p) => [p.id, p.team, p.slot, p.avatar]);
    for (let i = 0; i < 3; i++) room.tick();
    expect(room.phase).toBe('results');
    room.rematch(ids[0]!);
    expect(room.backToLobby(ids[1]!)).toBe(true);
    const st = room.state();
    expect(st.phase).toBe('lobby');
    expect(st.rematchVotes).toEqual([]);
    expect(st.players.map((p) => [p.id, p.team, p.slot, p.avatar])).toEqual(before);
    expect(st.players.every((p) => !p.ready && !p.placed)).toBe(true);
    expect(room.simState).toBeNull();
    expect(room.currentCourt).toBeNull();
    expect(sink.last('room:state', null)?.phase).toBe('lobby');
    // The room can start again after everyone readies up.
    for (const id of ids) room.setReady(id, true);
    expect(room.start(ids[0]!)).toBe(true);
  });

  it('Back to Lobby works while arranging and is rejected in lobby and playing with wrong_phase', () => {
    const { room, ids } = readyRoom(2);
    expect(room.backToLobby(ids[0]!)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('wrong_phase');
    room.start(ids[0]!);
    room.placed(ids[0]!);
    expect(room.backToLobby(ids[1]!)).toBe(true);
    expect(room.phase).toBe('lobby');
    expect(room.state().players.every((p) => !p.ready && !p.placed)).toBe(true);

    for (const id of ids) room.setReady(id, true);
    room.start(ids[0]!);
    for (const id of ids) room.placed(id);
    expect(room.phase).toBe('playing');
    expect(room.backToLobby(ids[0]!)).toBe(false);
    expect(sink.last('error', ids[0])?.code).toBe('wrong_phase');
    expect(room.phase).toBe('playing');
  });

  it('a leave during the match returns everyone to the lobby', () => {
    const { room, ids } = playing(3);
    room.leave(ids[2]!);
    expect(room.phase).toBe('lobby');
    expect(room.simState).toBeNull();
    expect(room.isLoopRunning).toBe(false);
    expect(room.state().players.every((p) => !p.ready)).toBe(true);
  });
});

describe('disconnects', () => {
  it('pauses mid-match, reports waitingFor/secondsLeft, and a reconnect restores slot and team', () => {
    const { room, ids, tokens } = playing(4);
    const c = ids[2]!;
    const before = room.state().players.find((p) => p.id === c)!;
    sink.clear();
    room.disconnect(c);
    expect(room.simState?.paused).toBe(true);
    expect(sink.last('game:paused')).toEqual({ paused: true, waitingFor: [c], secondsLeft: 30 });
    time.advance(10_000);
    expect(sink.last('game:paused')).toEqual({ paused: true, waitingFor: [c], secondsLeft: 20 });

    const r = room.join('Renamed', tokens.get(c));
    expect(r).toEqual({ ok: true, playerId: c, seatToken: tokens.get(c), reclaimed: true });
    room.announce(c);
    const after = room.state().players.find((p) => p.id === c)!;
    expect([after.slot, after.team, after.avatar, after.connected]).toEqual([before.slot, before.team, before.avatar, true]);
    expect(room.simState?.paused).toBe(false);
    expect(sink.last('game:paused')).toEqual({ paused: false, waitingFor: [], secondsLeft: 0 });
    expect(sink.last('game:layout', c)).toBeDefined();
    expect(sink.last('game:snap', c)).toBeDefined();
    // the expired hold timer must not fire later
    time.advance(HOLD);
    expect(room.phase).toBe('playing');
  });

  it('stays paused until every disconnected player is back', () => {
    const { room, ids, tokens } = playing(4);
    room.disconnect(ids[1]!);
    room.disconnect(ids[3]!);
    room.join('x', tokens.get(ids[1]!));
    room.announce(ids[1]!);
    expect(room.simState?.paused).toBe(true);
    expect(sink.last('game:paused')?.waitingFor).toEqual([ids[3]]);
  });

  it('returns to the lobby with scores discarded when a seat is not reclaimed in 30 s', () => {
    const { room, ids } = playing(4);
    room.disconnect(ids[3]!);
    time.advance(HOLD - 1);
    expect(room.phase).toBe('playing');
    time.advance(1);
    expect(room.phase).toBe('lobby');
    expect(room.simState).toBeNull();
    expect(room.state().players.map((p) => p.id)).toEqual(ids.slice(0, 3));
    expect(room.isLoopRunning).toBe(false);
  });

  it('holds lobby seats for 30 s, then removes them', () => {
    const room = makeRoom();
    const a = seat(room, 'A');
    const b = seat(room, 'B');
    room.disconnect(b);
    expect(room.state().players.find((p) => p.id === b)?.connected).toBe(false);
    time.advance(HOLD);
    expect(room.state().players.map((p) => p.id)).toEqual([a]);
  });

  it('a disconnect while arranging holds the seat; reconnecting re-sends the layout', () => {
    const { room, ids, tokens } = readyRoom(2);
    const [a, b] = [ids[0]!, ids[1]!];
    room.start(a);
    room.placed(b);
    room.disconnect(a);
    expect(room.phase).toBe('arranging');
    room.join('A', tokens.get(a));
    sink.clear();
    room.announce(a);
    expect(sink.last('game:layout', a)).toBeDefined();
    room.placed(a);
    expect(room.phase).toBe('playing');
  });
});

describe('registry', () => {
  it('generates codes from the alphabet', () => {
    for (let i = 0; i < 500; i++) expect(randomRoomCode(cryptoRandom)).toMatch(ROOM_CODE_REGEX);
  });

  it('keeps codes unique and deletes empty rooms after 60 s', () => {
    // Deterministic random: the first two codes collide, then differ.
    const seq = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
    let k = 0;
    const random = { bytes: (n: number) => Uint8Array.from({ length: n }, () => seq[k++ % seq.length]!) };
    const reg = new RoomRegistry({
      sim,
      now: time.now,
      serverTime: time.now,
      timers: time,
      random: { bytes: (n) => (k < 16 ? random.bytes(n) : cryptoRandom.bytes(n)) },
      log: silentLogger,
      holdMs: HOLD,
      gapMm: 8,
      emptyRoomMs: 60_000,
      sinkFor: () => sink,
    });
    const r1 = reg.create();
    const r2 = reg.create();
    expect(r1.code).toBe('AAAA');
    expect(r2.code).not.toBe('AAAA');

    const r = r1.join('A');
    if (!r.ok) throw new Error();
    r1.leave(r.playerId);
    time.advance(59_999);
    expect(reg.get('AAAA')).toBe(r1);
    time.advance(1);
    expect(reg.get('AAAA')).toBeUndefined();
    expect(reg.count).toBe(1);
    reg.dispose();
  });
});
