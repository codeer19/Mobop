import type { Court, DeviceSlot, Intent, SimEvent, SimState } from '@mobop/sim';
import type { SimApi } from '../../src/deps.js';

export interface FakeSim extends SimApi {
  /** Every intent the fake received, in order. */
  intents: Intent[];
  seeds: number[];
  courts: Court[];
  /** Emit matchEnd at this sim tick (Infinity = never). */
  matchEndAtTick: number;
}

/** Minimal stand-in for @mobop/sim that honours the contract shapes. */
export function createFakeSim(matchEndAtTick = Infinity): FakeSim {
  const fake: FakeSim = {
    intents: [],
    seeds: [],
    courts: [],
    matchEndAtTick,

    buildCourt(slots: readonly DeviceSlot[], opts: { gapMm?: number } = {}): Court {
      const gap = opts.gapMm ?? 8;
      if (slots.length === 0) throw new Error('no slots');
      const firstCyan = slots.findIndex((s) => s.team === 1);
      if (firstCyan <= 0 || slots.slice(firstCyan).some((s) => s.team === 0)) throw new Error('bad team order');
      const height = Math.min(...slots.map((s) => s.heightMm));
      let x = 0;
      const rects = slots.map((s) => {
        const r = { playerId: s.playerId, team: s.team, x, y: 0, w: s.widthMm, h: height };
        x += s.widthMm + gap;
        return r;
      });
      const lastCoral = rects[firstCyan - 1];
      const netX = lastCoral ? lastCoral.x + lastCoral.w + gap / 2 : 0;
      const floorY = height - 18;
      const court: Court = {
        rects,
        width: x - gap,
        height,
        floorY,
        netX,
        netHalfWidth: gap / 2 + 4,
        netTopY: floorY - 0.42 * height,
        gapMm: gap,
      };
      fake.courts.push(court);
      return court;
    },

    createMatch(court: Court, opts): SimState {
      fake.seeds.push(opts.seed);
      return {
        tick: 0,
        rng: opts.seed,
        phase: 'countdown',
        phaseTicks: 180,
        paused: false,
        court,
        ball: { x: court.netX / 2, y: 40, vx: 0, vy: 0 },
        ballAngle: 0,
        ballSpin: 0,
        players: court.rects.map((r) => ({
          id: r.playerId,
          team: r.team,
          x: r.x + r.w / 2,
          y: court.floorY - 9,
          vx: 0,
          vy: 0,
          onGround: true,
          facing: r.team === 0 ? 1 : -1,
          swingUntil: 0,
          swingDirX: 0,
          swingDirY: 0,
          swingPower: 0,
          noBumpUntil: 0,
          airBoostsLeft: 1,
        })),
        history: [],
        score: [0, 0],
        serving: 0,
        touches: { team: null, count: 0 },
        lastHitBy: null,
        cooldownUntil: {},
        clockTicks: (opts.matchSeconds ?? 0) * 60,
        goldenPoint: false,
        winner: null,
        mood: 'happy',
        pointsToWin: opts.pointsToWin ?? 5,
        serveHoldTicks: 0,
      };
    },

    step(state: SimState, intents: readonly Intent[]) {
      if (state.paused || state.phase === 'matchEnd') return { state, events: [] };
      const tick = state.tick + 1;
      const events: SimEvent[] = [];
      const players = state.players.map((p) => ({ ...p }));
      for (const i of intents) {
        fake.intents.push(i);
        const rect = state.court.rects.find((r) => r.playerId === i.playerId);
        events.push({ type: 'hit', playerId: i.playerId, team: rect?.team ?? 0, x: i.touchX, y: i.touchY, power: 1, touch: 1 });
        const p = players.find((b) => b.id === i.playerId);
        if (p) p.swingUntil = tick + 21; // 0.35 s swing
      }
      let next: SimState = {
        ...state,
        tick,
        ball: { ...state.ball, x: state.ball.x + 1 },
        ballAngle: state.ballAngle + 0.1,
        players,
      };
      if (tick >= fake.matchEndAtTick) {
        next = { ...next, phase: 'matchEnd', winner: 0, score: [5, 2] };
        events.push({ type: 'matchEnd', winner: 0, score: [5, 2] });
      }
      return { state: next, events };
    },

    setPaused(state: SimState, paused: boolean): SimState {
      return { ...state, paused };
    },
  };
  return fake;
}
