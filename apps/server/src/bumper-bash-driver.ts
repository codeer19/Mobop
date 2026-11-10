import { AVATARS, BASH_LIMITS, carColourForSlot, toBashSnap, type BashSnap } from '@mobop/protocol';
import type { Arena, BashEvent, BashIntent, BashState } from '@mobop/bash-sim';
import type { BashSimApi } from './deps.js';
import type { DriverSeat, GameDriver } from './game-driver.js';

export type BumperBashDriver = GameDriver<'bumper-bash', Arena, BashState, BashIntent, BashEvent, BashSnap>;

/** Match length / lives overrides passed to createMatch (test/dev env). Omitted = sim defaults. */
export interface BashOverrides {
  matchSeconds?: number;
  lives?: number;
}

/**
 * Bumper Bash (game 3, decision 0009). Free-for-all: every seat is team 0 on the wire. Phones are ordered
 * by join order; seat i (its slot, = its index in arena.rects) drives the car colour carColourForSlot(i):
 * red, blue, green, orange. Seats also get distinct friend avatars in join order (pip, splash, jam, zest)
 * for the lobby list, as in Ghost Chase. No lag compensation in v1: a swipe applies on the current tick.
 */
export function createBumperBashDriver(bash: BashSimApi, overrides?: BashOverrides): BumperBashDriver {
  return {
    gameId: 'bumper-bash',
    simNames: { build: 'buildArena', create: 'createMatch' },
    assignSeats(seats) {
      seats.forEach((s, i) => {
        s.team = 0;
        s.avatar = AVATARS[i] ?? s.avatar;
      });
    },
    slotOrder<T extends DriverSeat>(seats: readonly T[]): T[] {
      return [...seats];
    },
    checkStart: () => null,
    buildLayout(slots, gapMm) {
      return bash.buildArena(
        slots.map((s) => ({ playerId: s.playerId, widthMm: s.widthMm, heightMm: s.heightMm })),
        { gapMm },
      );
    },
    create(arena, seed) {
      const players = arena.rects.map((r, i) => ({ playerId: r.playerId, colour: carColourForSlot(i) }));
      return bash.createMatch(arena, players, {
        seed,
        ...(overrides?.matchSeconds !== undefined ? { matchSeconds: overrides.matchSeconds } : {}),
        ...(overrides?.lives !== undefined ? { lives: overrides.lives } : {}),
      });
    },
    step(state, intents) {
      const r = bash.step(state, intents);
      return { state: r.state, events: r.events, over: r.events.some((e) => e.type === 'matchEnd') };
    },
    setPaused: (state, paused) => bash.setPaused(state, paused),
    isPaused: (state) => state.paused,
    tickOf: (state) => state.tick,
    finalScore: () => null,
    accepts: (i): i is BashIntent => i.kind === 'drive',
    snapshot: (s, ctx) => toBashSnap(s, ctx.serverTime),
    sendLayout: (sink, to, arena) => sink.send(to, 'bash:layout', { arena }),
    sendSnap: (sink, to, snap) => sink.send(to, 'bash:snap', snap),
    sendEvents(sink, tick, events) {
      // The schema allows at most BASH_LIMITS.maxEvents per message; a step emits far fewer.
      for (let i = 0; i < events.length; i += BASH_LIMITS.maxEvents) {
        sink.send(null, 'bash:events', { tick, events: events.slice(i, i + BASH_LIMITS.maxEvents) });
      }
    },
  };
}
