/**
 * A Ghost Chase room against the REAL @mobop/chase-sim (no fakes): every message the room sends
 * must pass the protocol schemas, and an untouched ghost must crash and end the run.
 */
import { describe, expect, it } from 'vitest';
import { chaseEventsSchema, chaseLayoutSchema, chaseSnapSchema, roomStateSchema } from '@mobop/protocol';
import { cryptoRandom, realChaseSim, silentLogger } from '../src/deps.js';
import { createFakeSim } from './helpers/fake-sim.js';
import { Room } from '../src/room.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';

describe('real chase-sim through a room', () => {
  it('lobby → run → crash → results with schema-valid messages', () => {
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
        random: cryptoRandom,
        log: silentLogger,
        sink,
        holdMs: 30_000,
        gapMm: 8,
      },
      'ghost-chase',
    );
    const ids = ['A', 'B', 'C'].map((n) => {
      const r = room.join(n);
      if (!r.ok) throw new Error(r.error);
      room.announce(r.playerId);
      return r.playerId;
    });
    for (const id of ids) {
      room.setDevice(id, { widthMm: 70, heightMm: 150, pxPerMm: 5.6 });
      room.setReady(id, true);
    }
    expect(room.start(ids[0]!)).toBe(true);
    for (const id of ids) room.placed(id);
    expect(room.phase).toBe('playing');

    // At most 5 minutes of run time; the ghost gets no input, so it must hit something.
    for (let i = 0; i < 60 * 300 && room.phase === 'playing'; i++) room.tick();
    expect(room.phase).toBe('results');

    for (const s of sink.sent) {
      const schema =
        s.event === 'chase:layout'
          ? chaseLayoutSchema
          : s.event === 'chase:snap'
            ? chaseSnapSchema
            : s.event === 'chase:events'
              ? chaseEventsSchema
              : s.event === 'room:state'
                ? roomStateSchema
                : null;
      if (!schema) continue;
      const r = schema.safeParse(s.payload);
      expect(r.success, `${s.event}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
    }
    const final = sink.last('chase:snap', null)!;
    expect(final.phase).toBe('over');
    expect(final.crashedInto).not.toBeNull();
    expect(final.best).toBe(final.distance);
    expect(sink.of('chase:events').flatMap((e) => e.events).some((e) => e.type === 'runEnd')).toBe(true);
  });
});
