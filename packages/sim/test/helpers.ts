import { buildCourt } from '../src/court.js';
import { createMatch, step } from '../src/match.js';
import type { Ball, Court, DeviceSlot, Intent, PlayerBody, SimEvent, SimState, Team } from '../src/types.js';

/** Coral phones for a given player count (gameplay-rules.md: 2 -> 1v1, 3 -> 1v2, 4 -> 2v2). */
export function coralCount(n: number): number {
  return n === 3 ? 1 : Math.floor(n / 2);
}

/** n phones of w x h mm, coral first. */
export function slots(n: number, w = 70, h = 150): DeviceSlot[] {
  const coral = coralCount(n);
  return Array.from({ length: n }, (_, i) => ({
    playerId: `p${i}`,
    team: (i < coral ? 0 : 1) as Team,
    widthMm: w,
    heightMm: h,
  }));
}

/**
 * 4 phones, 70 x 150 mm, gap 8. Rects: p0 0..70, p1 78..148 (coral), p2 156..226, p3 234..304 (cyan).
 * netX 152, netHalfWidth 8, floorY 132, netTopY 69. Slimes start at x = 35, 113, 191, 269 and y = 124
 * (PLAYER_RADIUS_MM 8). Coral slimes move in x 8..136, cyan in 168..296 (team sides).
 */
export function court4(): Court {
  return buildCourt(slots(4));
}

/** A fresh match already in rally (no serve hold), ball as given, history cleared. */
export function rallyState(court: Court, ball: Partial<Ball>, over: Partial<SimState> = {}): SimState {
  const s = createMatch(court, { seed: 1 });
  return {
    ...s,
    phase: 'rally',
    phaseTicks: 0,
    serveHoldTicks: 0,
    ball: { x: 100, y: 60, vx: 0, vy: 0, ...ball },
    history: [],
    ...over,
  };
}

/** Returns a copy of `s` with player `id` patched. */
export function withPlayer(s: SimState, id: string, patch: Partial<PlayerBody>): SimState {
  return { ...s, players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function player(s: SimState, id: string): PlayerBody {
  const p = s.players.find((q) => q.id === id);
  if (!p) throw new Error(`no player ${id}`);
  return p;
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

/** Steps (no intents) until pred(state, events of that tick) holds or maxTicks elapse. */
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

export function swipe(playerId: string, vx: number, vy: number, renderTick = 0): Intent {
  return { kind: 'flick', playerId, touchX: 0, touchY: 0, vx, vy, renderTick };
}

export function tap(playerId: string, renderTick = 0): Intent {
  return { kind: 'tap', playerId, touchX: 0, touchY: 0, renderTick };
}

export function count(events: readonly SimEvent[], type: SimEvent['type']): number {
  return events.filter((e) => e.type === type).length;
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
