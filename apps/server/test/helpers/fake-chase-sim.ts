import type { ChaseEvent, ChaseIntent, ChaseState, Obstacle, Track, TrackSlot } from '@mobop/chase-sim';
import type { ChaseSimApi } from '../../src/deps.js';

export interface FakeChaseSim extends ChaseSimApi {
  /** Every intent the fake received, in order. */
  intents: ChaseIntent[];
  seeds: number[];
  tracks: Track[];
  /** End the run (crash + runEnd) at this run tick (Infinity = never). */
  runEndAtTick: number;
}

/** Minimal stand-in for @mobop/chase-sim that honours the contract shapes. The ghost moves 1 mm per tick. */
export function createFakeChaseSim(runEndAtTick = Infinity): FakeChaseSim {
  const fake: FakeChaseSim = {
    intents: [],
    seeds: [],
    tracks: [],
    runEndAtTick,

    buildTrack(slots: readonly TrackSlot[], opts: { gapMm?: number } = {}): Track {
      const gap = opts.gapMm ?? 8;
      if (slots.length === 0) throw new Error('no slots');
      const height = Math.min(...slots.map((s) => s.heightMm));
      let x = 0;
      const rects = slots.map((s) => {
        const r = { playerId: s.playerId, x, y: 0, w: s.widthMm, h: height };
        x += s.widthMm + gap;
        return r;
      });
      const track: Track = { rects, length: x, height, floorY: height - 18, gapMm: gap };
      fake.tracks.push(track);
      return track;
    },

    createRun(track: Track, opts): ChaseState {
      fake.seeds.push(opts.seed);
      return {
        track,
        tick: 0,
        phase: 'countdown',
        phaseTicks: 0,
        paused: false,
        rng: opts.seed,
        ghost: { x: 10, y: track.floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false },
        speed: 80,
        distance: 0,
        // One obstacle far behind (never in a snapshot) and 70 ahead (snapshots carry at most 64).
        obstacles: [
          { id: 0, kind: 'crate', x: -100 },
          ...Array.from({ length: 70 }, (_, i): Obstacle => ({ id: i + 1, kind: i % 2 ? 'bat' : 'crate', x: 60 + i * 30 })),
        ],
        nextObstacleId: 71,
        spawnedTo: 60 + 69 * 30,
        activeSlot: 0,
        graceSlot: null,
        graceUntil: 0,
        crashedInto: null,
      };
    },

    step(state: ChaseState, intents: readonly ChaseIntent[]) {
      if (state.paused || state.phase === 'over') return { state, events: [] };
      const tick = state.tick + 1;
      const events: ChaseEvent[] = [];
      for (const i of intents) {
        fake.intents.push(i);
        events.push(i.kind === 'jump' ? { type: 'jump', x: state.ghost.x } : { type: 'slide', x: state.ghost.x });
      }
      let next: ChaseState = {
        ...state,
        tick,
        phase: 'run',
        phaseTicks: state.phaseTicks + 1,
        ghost: { ...state.ghost, x: state.ghost.x + 1 },
        distance: state.distance + 1,
      };
      if (tick >= fake.runEndAtTick) {
        next = { ...next, phase: 'over', phaseTicks: 0, crashedInto: 1, ghost: { ...next.ghost, state: 'crash' } };
        events.push({ type: 'crash', x: next.ghost.x, obstacleId: 1, kind: 'crate', slot: next.activeSlot });
        events.push({ type: 'runEnd', distance: next.distance });
      }
      return { state: next, events };
    },

    setPaused(state: ChaseState, paused: boolean): ChaseState {
      return { ...state, paused };
    },
  };
  return fake;
}
