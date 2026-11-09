import { MAX_PLAYERS, autoTeam, toSnapPlayer, type Avatar, type GameSnap } from '@mobop/protocol';
import type { Court, Intent, SimEvent, SimState, Team } from '@mobop/sim';
import type { SimApi } from './deps.js';
import type { DriverSeat, GameDriver } from './game-driver.js';

export interface MatchOverrides {
  pointsToWin?: number;
  matchSeconds?: number;
}

export type SlimeVolleyDriver = GameDriver<'slime-volley', Court, SimState, Intent, SimEvent, GameSnap>;

/** Slime Volley (game 1). Behaviour and wire format are exactly those of the pre-0008 Room. */
export function createSlimeVolleyDriver(sim: SimApi, match?: MatchOverrides): SlimeVolleyDriver {
  return {
    gameId: 'slime-volley',
    simNames: { build: 'buildCourt', create: 'createMatch' },

    /**
     * Automatic teams (gameplay-rules.md v2) by join order, host first:
     * 2 players → Coral, Cyan; 3 → Coral, Cyan, Cyan; 4 → Coral, Coral, Cyan, Cyan.
     * Slimes match their team: Coral plays Pip then Zest, Cyan plays Splash then Jam.
     */
    assignSeats(seats) {
      const byTeam: Record<Team, Avatar[]> = { 0: ['pip', 'zest'], 1: ['splash', 'jam'] };
      const used: Record<Team, number> = { 0: 0, 1: 0 };
      seats.forEach((s, i) => {
        s.team = autoTeam(i, seats.length);
        s.avatar = byTeam[s.team][used[s.team]++] ?? s.avatar;
      });
    },

    /** Left-to-right order: coral (team 0) in join order, then cyan in join order. */
    slotOrder<T extends DriverSeat>(seats: readonly T[]): T[] {
      return [...seats.filter((s) => s.team === 0), ...seats.filter((s) => s.team === 1)];
    },

    checkStart(seats) {
      const c: [number, number] = [0, 0];
      for (const s of seats) c[s.team]++;
      if (c[0] === 0 || c[1] === 0) return { code: 'team_empty', message: 'Both teams need a player.' };
      return null;
    },

    buildLayout(slots, gapMm) {
      return sim.buildCourt(
        slots.map((s) => ({ playerId: s.playerId, team: s.team, widthMm: s.widthMm, heightMm: s.heightMm })),
        { gapMm },
      );
    },

    create(court, seed) {
      return sim.createMatch(court, {
        seed,
        ...(match?.pointsToWin !== undefined ? { pointsToWin: match.pointsToWin } : {}),
        ...(match?.matchSeconds !== undefined ? { matchSeconds: match.matchSeconds } : {}),
      });
    },

    step(state, intents) {
      const r = sim.step(state, intents);
      return { state: r.state, events: r.events, over: r.events.some((e) => e.type === 'matchEnd') };
    },

    setPaused: (state, paused) => sim.setPaused(state, paused),
    isPaused: (state) => state.paused,
    tickOf: (state) => state.tick,
    finalScore: () => null,
    accepts: (i): i is Intent => i.kind === 'flick' || i.kind === 'tap',

    snapshot(s, ctx) {
      return {
        tick: s.tick,
        serverTime: ctx.serverTime,
        phase: s.phase,
        phaseTicks: s.phaseTicks,
        paused: s.paused,
        ball: { x: s.ball.x, y: s.ball.y, vx: s.ball.vx, vy: s.ball.vy },
        ballAngle: s.ballAngle,
        players: s.players.slice(0, MAX_PLAYERS).map((p) => toSnapPlayer(p, s.tick)),
        score: [s.score[0], s.score[1]],
        serving: s.serving,
        touches: { team: s.touches.team, count: s.touches.count },
        clockTicks: s.clockTicks,
        goldenPoint: s.goldenPoint,
        winner: s.winner,
        mood: s.mood,
      };
    },

    sendLayout: (sink, to, court) => sink.send(to, 'game:layout', { court }),
    sendSnap: (sink, to, snap) => sink.send(to, 'game:snap', snap),
    sendEvents: (sink, tick, events) => sink.send(null, 'game:events', { tick, events: [...events] }),
  };
}
