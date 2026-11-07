import { buildCourt } from '../src/court.js';
import { createMatch, step } from '../src/match.js';
import type { Ball, Court, DeviceSlot, Intent, SimEvent, SimState, Team } from '../src/types.js';

/** n phones of 70 x 150 mm, first half coral, rest cyan (2 -> 1v1, 3 -> 2v1, 4 -> 2v2). */
export function slots(n: number, w = 70, h = 150): DeviceSlot[] {
  const coral = n === 3 ? 2 : Math.floor(n / 2);
  return Array.from({ length: n }, (_, i) => ({
    playerId: `p${i}`,
    team: (i < coral ? 0 : 1) as Team,
    widthMm: w,
    heightMm: h,
  }));
}

export function court4(): Court {
  return buildCourt(slots(4));
}

/** A fresh match already in rally with the given ball, history cleared. */
export function rallyState(court: Court, ball: Partial<Ball>, over: Partial<SimState> = {}): SimState {
  const s = createMatch(court, { seed: 1 });
  return {
    ...s,
    phase: 'rally',
    phaseTicks: 0,
    mood: 'happy',
    ball: { x: 100, y: 60, vx: 0, vy: 0, ...ball },
    history: [],
    ...over,
  };
}

export function run(state: SimState, ticks: number, intents: (s: SimState) => Intent[] = () => []): {
  state: SimState;
  events: SimEvent[];
  states: SimState[];
} {
  let s = state;
  const events: SimEvent[] = [];
  const states: SimState[] = [s];
  for (let i = 0; i < ticks; i++) {
    const r = step(s, intents(s));
    s = r.state;
    events.push(...r.events);
    states.push(s);
  }
  return { state: s, events, states };
}

/** Steps until pred(state, events of that tick) holds or maxTicks elapse. */
export function runUntil(
  state: SimState,
  pred: (s: SimState, ev: SimEvent[]) => boolean,
  maxTicks = 2000,
): { state: SimState; ticks: number; events: SimEvent[] } {
  let s = state;
  const all: SimEvent[] = [];
  for (let i = 1; i <= maxTicks; i++) {
    const r = step(s, []);
    s = r.state;
    all.push(...r.events);
    if (pred(s, r.events)) return { state: s, ticks: i, events: all };
  }
  return { state: s, ticks: -1, events: all };
}

export function flick(playerId: string, ball: Ball, vx: number, vy: number, renderTick: number): Intent {
  return { kind: 'flick', playerId, touchX: ball.x, touchY: ball.y, vx, vy, renderTick };
}

export function tap(playerId: string, ball: Ball, renderTick: number): Intent {
  return { kind: 'tap', playerId, touchX: ball.x, touchY: ball.y, renderTick };
}

/** Deep copy of plain data for purity checks. Keeps -0 (JSON would turn it into 0). */
export function deepClone<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x: unknown) => deepClone(x)) as T;
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = deepClone(x);
    return out as T;
  }
  return v;
}
