import type { Arena, ArenaSlot, BashEvent, BashIntent, BashState, Car, CarColour, MatchOptions } from '@mobop/bash-sim';
import type { BashSimApi } from '../../src/deps.js';

export interface FakeBashSim extends BashSimApi {
  /** Every intent the fake received, in order. */
  intents: BashIntent[];
  seeds: number[];
  arenas: Arena[];
  /** The players (with colours) and options of every createMatch call. */
  matches: { players: { playerId: string; colour: CarColour }[]; opts: MatchOptions }[];
  /** End the match (out + matchEnd) at this match tick (Infinity = never). */
  matchEndAtTick: number;
}

/** Minimal stand-in for @mobop/bash-sim that honours the contract shapes. A swipe sets the car's velocity. */
export function createFakeBashSim(matchEndAtTick = Infinity): FakeBashSim {
  const fake: FakeBashSim = {
    intents: [],
    seeds: [],
    arenas: [],
    matches: [],
    matchEndAtTick,
    buildArena(slots: readonly ArenaSlot[], opts: { gapMm?: number } = {}): Arena {
      const gap = opts.gapMm ?? 8;
      if (slots.length === 0) throw new Error('no slots');
      const height = Math.min(...slots.map((s) => s.heightMm));
      let x = 0;
      const rects = slots.map((s) => {
        const r = { playerId: s.playerId, x, y: 0, w: s.widthMm, h: height };
        x += s.widthMm + gap;
        return r;
      });
      const width = x - gap;
      const arena: Arena = { rects, width, height, gapMm: gap, line: { x0: 6, y0: 26, x1: width - 6, y1: height - 6, r: 18 } };
      fake.arenas.push(arena);
      return arena;
    },
    createMatch(arena, players, opts): BashState {
      fake.seeds.push(opts.seed);
      fake.matches.push({ players: players.map((p) => ({ ...p })), opts: { ...opts } });
      const cars: Car[] = players.map((p, i) => {
        const r = arena.rects[i]!;
        return {
          playerId: p.playerId,
          colour: p.colour,
          slot: i,
          x: r.x + r.w / 2,
          y: r.h / 2,
          vx: 0,
          vy: 0,
          angle: 0,
          spin: 0,
          state: 'drive',
          stateTicks: 0,
          lives: opts.lives ?? 2,
          protectedUntil: 90,
          nextInputTick: 0,
          lastHitBy: null,
          lastHitTick: 0,
          kos: 0,
          outTick: null,
        };
      });
      return {
        arena,
        tick: 0,
        phase: 'countdown',
        phaseTicks: 0,
        paused: false,
        rng: opts.seed,
        cars,
        line: { ...arena.line },
        clockTicks: (opts.matchSeconds ?? 90) * 60,
        winner: null,
        ranking: [],
      };
    },
    step(state, intents) {
      if (state.paused || state.phase === 'over') return { state, events: [] };
      const tick = state.tick + 1;
      const events: BashEvent[] = [];
      const cars = state.cars.map((c) => ({ ...c }));
      for (const i of intents) {
        fake.intents.push(i);
        const car = cars.find((c) => c.playerId === i.playerId);
        if (!car) continue;
        car.vx = i.vx;
        car.vy = i.vy;
        events.push({ type: 'drive', playerId: i.playerId, vx: i.vx, vy: i.vy });
      }
      for (const c of cars) {
        c.x += c.vx / 60;
        c.y += c.vy / 60;
        c.stateTicks++;
      }
      let next: BashState = {
        ...state,
        tick,
        phase: 'battle',
        phaseTicks: state.phaseTicks + 1,
        cars,
        clockTicks: Math.max(0, state.clockTicks - 1),
      };
      if (tick >= fake.matchEndAtTick) {
        const ranking = cars.map((c) => c.playerId);
        const loser = cars.at(-1)!;
        loser.state = 'out';
        loser.lives = 0;
        loser.outTick = tick;
        next = { ...next, phase: 'over', phaseTicks: 0, winner: ranking[0] ?? null, ranking };
        events.push({ type: 'out', playerId: loser.playerId, place: cars.length });
        events.push({ type: 'matchEnd', winner: next.winner, ranking });
      }
      return { state: next, events };
    },
    setPaused(state, paused) {
      return { ...state, paused };
    },
  };
  return fake;
}
