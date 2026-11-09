import { AVATARS, CHASE_LIMITS, toChaseSnap, type ChaseSnap } from '@mobop/protocol';
import type { ChaseEvent, ChaseIntent, ChaseState, Track } from '@mobop/chase-sim';
import type { ChaseSimApi } from './deps.js';
import type { DriverSeat, GameDriver } from './game-driver.js';

export type GhostChaseDriver = GameDriver<'ghost-chase', Track, ChaseState, ChaseIntent, ChaseEvent, ChaseSnap>;

/**
 * Ghost Chase (game 2, decision 0008). No teams: every seat is team 0 on the wire. Phones are
 * ordered by join order and get distinct friend avatars in join order (pip, splash, jam, zest).
 */
export function createGhostChaseDriver(chase: ChaseSimApi): GhostChaseDriver {
  return {
    gameId: 'ghost-chase',
    simNames: { build: 'buildTrack', create: 'createRun' },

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
      return chase.buildTrack(
        slots.map((s) => ({ playerId: s.playerId, widthMm: s.widthMm, heightMm: s.heightMm })),
        { gapMm },
      );
    },

    create: (track, seed) => chase.createRun(track, { seed }),

    step(state, intents) {
      const r = chase.step(state, intents);
      return { state: r.state, events: r.events, over: r.events.some((e) => e.type === 'runEnd') };
    },

    setPaused: (state, paused) => chase.setPaused(state, paused),
    isPaused: (state) => state.paused,
    tickOf: (state) => state.tick,
    finalScore: (state) => state.distance,
    accepts: (i): i is ChaseIntent => i.kind === 'jump' || i.kind === 'slide',
    snapshot: (s, ctx) => toChaseSnap(s, ctx.serverTime, ctx.best),

    sendLayout: (sink, to, track) => sink.send(to, 'chase:layout', { track }),
    sendSnap: (sink, to, snap) => sink.send(to, 'chase:snap', snap),
    sendEvents(sink, tick, events) {
      // The schema allows at most CHASE_LIMITS.maxEvents per message; a step emits far fewer.
      for (let i = 0; i < events.length; i += CHASE_LIMITS.maxEvents) {
        sink.send(null, 'chase:events', { tick, events: events.slice(i, i + CHASE_LIMITS.maxEvents) });
      }
    },
  };
}
