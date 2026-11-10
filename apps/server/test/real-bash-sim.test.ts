/**
 * A Bumper Bash room against the REAL @mobop/bash-sim (no fakes): every message the room sends must pass
 * the protocol schemas, and a car that keeps driving off the left rim must be knocked out twice, so the
 * other player wins and the room goes to results.
 */
import { describe, expect, it } from 'vitest';
import {
  bashEventsSchema,
  bashLayoutSchema,
  bashSnapSchema,
  carColourForSlot,
  roomStateSchema,
} from '@mobop/protocol';
import { cryptoRandom, realBashSim, silentLogger } from '../src/deps.js';
import { createFakeSim } from './helpers/fake-sim.js';
import { Room } from '../src/room.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';

describe('real bash-sim through a room', () => {
  it('lobby → battle → knockouts → results with schema-valid messages', () => {
    const time = new ManualTime();
    const sink = new RecordingSink();
    const room = new Room(
      'ABCD',
      {
        sim: createFakeSim(),
        bashSim: realBashSim,
        now: time.now,
        serverTime: time.now,
        timers: time,
        random: cryptoRandom,
        log: silentLogger,
        sink,
        holdMs: 30_000,
        gapMm: 8,
      },
      'bumper-bash',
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
    expect(room.bashState?.cars.map((c) => [c.playerId, c.colour, c.slot])).toEqual(
      ids.map((id, i) => [id, carColourForSlot(i), i]),
    );

    // A keeps swiping left, C keeps swiping right (both off the rim); B does nothing and must win.
    // Bounded by the 90 s clock plus overtime; the sim's own cooldown drops the extra swipes.
    for (let i = 0; i < 60 * 240 && room.phase === 'playing'; i++) {
      if (i % 6 === 0) {
        room.input({ kind: 'drive', playerId: ids[0]!, vx: -450, vy: 0 });
        room.input({ kind: 'drive', playerId: ids[2]!, vx: 450, vy: 0 });
      }
      room.tick();
    }
    expect(room.phase).toBe('results');

    const schemaFor = {
      'bash:layout': bashLayoutSchema,
      'bash:snap': bashSnapSchema,
      'bash:events': bashEventsSchema,
      'room:state': roomStateSchema,
    } as const;
    for (const s of sink.sent) {
      const schema = schemaFor[s.event as keyof typeof schemaFor];
      if (!schema) continue;
      const r = schema.safeParse(s.payload);
      expect(r.success, `${s.event}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
    }
    const events = sink.of('bash:events').flatMap((e) => e.events);
    const types = events.map((e) => e.type);
    expect(types).toContain('go');
    expect(types).toContain('drive');
    expect(events.filter((e) => e.type === 'ko' && e.playerId === ids[0])).toHaveLength(2);
    expect(types.filter((t) => t === 'matchEnd')).toHaveLength(1);
    const final = sink.last('bash:snap', null)!;
    expect(final.phase).toBe('over');
    expect(final.winner).toBe(ids[1]);
    expect(final.ranking[0]).toBe(ids[1]);
    expect(final.cars.find((c) => c.playerId === ids[0])).toMatchObject({ state: 'out', lives: 0 });
  });
});
