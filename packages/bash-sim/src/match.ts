import { insetLine, insideLine, lineNormal, overtimeScale, scaledLine } from './arena.js';
import { applyDrive, capSpeed, integrate } from './car.js';
import { resolveContact, separate } from './collide.js';
import {
  BUMP_RETOUCH_IMPULSE,
  CAR_RADIUS_MM,
  CONTACT_SLOP_MM,
  COUNTDOWN_SECONDS,
  COUNTDOWN_TICKS,
  DT,
  FALL_MIN_OUT_SPEED,
  FALL_TICKS,
  FRICTION_LINEAR,
  HIT_CREDIT_MIN_IMPULSE,
  KO_CREDIT_TICKS,
  LIVES,
  MATCH_SECONDS,
  MAX_PHONES,
  MAX_SPEED,
  POSITION_ITERATIONS,
  RESPAWN_DELAY_TICKS,
  SPAWN_EDGE_MARGIN_MM,
  SPAWN_GRID_MM,
  SPAWN_HOME_WEIGHT,
  SPAWN_OWN_PHONE_BONUS_MM,
  SPAWN_PROTECT_TICKS,
  SPAWN_SAFE_CAP_MM,
  SUBSTEPS,
  TICK_HZ,
  WALL_RESTITUTION,
} from './constants.js';
import type {
  Arena,
  BashEvent,
  BashIntent,
  BashPhase,
  BashState,
  BashStepResult,
  Car,
  CarColour,
  MatchOptions,
  RoundRect,
} from './types.js';

/** Angle that faces the arena's horizontal centre from x. */
function faceCentre(arena: Arena, x: number): number {
  const cx = (arena.line.x0 + arena.line.x1) / 2;
  return x <= cx ? 0 : Math.PI;
}

function lineCentreY(line: RoundRect): number {
  return (line.y0 + line.y1) / 2;
}

/** Index of the phone rect whose x range contains x (nearest rect in a gap). */
function rectIndexAt(arena: Arena, x: number): number {
  let best = 0;
  let bestD = Infinity;
  arena.rects.forEach((r, i) => {
    const d = x < r.x ? r.x - x : x > r.x + r.w ? x - (r.x + r.w) : 0;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * CONTRACT. A fresh match in 'countdown'. players are in arena.rects order: with one player per phone, car i
 * starts at the centre of phone i; otherwise (e.g. solo practice with bots) the cars are spread evenly
 * across the line. Every car faces the arena's centre.
 */
export function createMatch(
  arena: Arena,
  players: readonly { playerId: string; colour: CarColour }[],
  opts: MatchOptions,
): BashState {
  if (!Number.isFinite(opts.seed)) throw new Error('createMatch: seed must be a finite number');
  if (players.length < 1 || players.length > MAX_PHONES) {
    throw new Error(`createMatch: need 1..${MAX_PHONES} players, got ${players.length}`);
  }
  if (new Set(players.map((p) => p.playerId)).size !== players.length) {
    throw new Error('createMatch: duplicate playerId');
  }
  const matchSeconds = opts.matchSeconds ?? MATCH_SECONDS;
  const lives = opts.lives ?? LIVES;
  if (!Number.isFinite(matchSeconds) || matchSeconds <= 0) throw new Error(`createMatch: invalid matchSeconds ${matchSeconds}`);
  if (!Number.isInteger(lives) || lives < 1) throw new Error(`createMatch: invalid lives ${lives}`);
  const line = arena.line;
  const n = players.length;
  const onePerPhone = n === arena.rects.length;
  const xMin = line.x0 + SPAWN_EDGE_MARGIN_MM;
  const xMax = line.x1 - SPAWN_EDGE_MARGIN_MM;
  const cars: Car[] = players.map((p, i) => {
    const r = arena.rects[i];
    let x = onePerPhone && r ? r.x + r.w / 2 : line.x0 + ((i + 0.5) / n) * (line.x1 - line.x0);
    if (xMin <= xMax) x = Math.min(xMax, Math.max(xMin, x));
    const slot = onePerPhone ? i : rectIndexAt(arena, x);
    return {
      playerId: p.playerId,
      colour: p.colour,
      slot,
      x,
      y: lineCentreY(line),
      vx: 0,
      vy: 0,
      angle: faceCentre(arena, x),
      spin: 0,
      state: 'drive',
      stateTicks: 0,
      lives,
      protectedUntil: 0,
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
    rng: opts.seed >>> 0,
    cars,
    line,
    clockTicks: Math.round(matchSeconds * TICK_HZ),
    winner: null,
    ranking: [],
  };
}

/** CONTRACT. Pause or resume. While paused, step() changes nothing. */
export function setPaused(state: BashState, paused: boolean): BashState {
  return state.paused === paused ? state : { ...state, paused };
}

/**
 * Ranking order: still in (outTick null) first; then later outTick; then more lives; then more KOs;
 * then lower slot index (deterministic). Negative = a ranks better than b.
 */
export function compareCars(a: Car, b: Car): number {
  const ain = a.outTick === null;
  const bin = b.outTick === null;
  if (ain !== bin) return ain ? -1 : 1;
  if (!ain && a.outTick !== b.outTick) return (b.outTick ?? 0) - (a.outTick ?? 0);
  if (a.lives !== b.lives) return b.lives - a.lives;
  if (a.kos !== b.kos) return b.kos - a.kos;
  return a.slot - b.slot;
}

/** Player ids, best first. */
export function rankCars(cars: readonly Car[]): string[] {
  return cars
    .map((c, i) => ({ c, i }))
    .sort((p, q) => compareCars(p.c, q.c) || p.i - q.i)
    .map((p) => p.c.playerId);
}

function placeOf(cars: readonly Car[], idx: number): number {
  const me = cars[idx]!;
  let better = 0;
  cars.forEach((c, i) => {
    if (i !== idx && (compareCars(c, me) < 0 || (compareCars(c, me) === 0 && i < idx))) better++;
  });
  return better + 1;
}

/** A car "has lives" for the match-end rule: on the board or respawning with lives, or still falling. */
function contender(c: Car): boolean {
  return c.state !== 'out' && (c.lives > 0 || c.state === 'falling');
}

/**
 * The safest respawn point: a grid (SPAWN_GRID_MM, centred on the line) inside the current line inset by
 * SPAWN_EDGE_MARGIN_MM. Score = min(distance to the nearest other driving car, SPAWN_SAFE_CAP_MM)
 * + SPAWN_OWN_PHONE_BONUS_MM on the car's own phone - SPAWN_HOME_WEIGHT * distance to the own phone's centre.
 * Deterministic (fixed scan order, strict improvement).
 */
export function safestSpawn(arena: Arena, line: RoundRect, cars: readonly Car[], idx: number): { x: number; y: number } {
  const me = cars[idx]!;
  const inner = insetLine(line, SPAWN_EDGE_MARGIN_MM);
  const cx = (inner.x0 + inner.x1) / 2;
  const cy = (inner.y0 + inner.y1) / 2;
  const home = arena.rects[me.slot];
  const hx = home ? home.x + home.w / 2 : cx;
  const others = cars.filter((c, i) => i !== idx && c.state === 'drive');
  const kx = Math.floor((inner.x1 - inner.x0) / 2 / SPAWN_GRID_MM);
  const ky = Math.floor((inner.y1 - inner.y0) / 2 / SPAWN_GRID_MM);
  let best = { x: cx, y: cy };
  let bestScore = -Infinity;
  for (let j = -ky; j <= ky; j++) {
    for (let i = -kx; i <= kx; i++) {
      const x = cx + i * SPAWN_GRID_MM;
      const y = cy + j * SPAWN_GRID_MM;
      if (!insideLine(inner, x, y)) continue;
      let minD = SPAWN_SAFE_CAP_MM;
      for (const o of others) minD = Math.min(minD, Math.hypot(o.x - x, o.y - y));
      const onHome = home !== undefined && x >= home.x && x <= home.x + home.w;
      const score = minD + (onHome ? SPAWN_OWN_PHONE_BONUS_MM : 0) - SPAWN_HOME_WEIGHT * Math.hypot(x - hx, y - cy);
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

/**
 * CONTRACT. Advance exactly one tick (1/60 s). Pure: never mutates `state` (cars are copied; the arena is
 * shared). Paused: same state, no events. Countdown: one 'countdown' event per second, then 'go'.
 * Intents are ignored in countdown / over / paused, for cars that are not driving, and during the cooldown.
 * After 'over' only phaseTicks advances.
 */
export function step(state: BashState, intents: readonly BashIntent[]): BashStepResult {
  if (state.paused) return { state, events: [] };
  if (state.phase === 'over') return { state: { ...state, phaseTicks: state.phaseTicks + 1 }, events: [] };
  if (state.phase === 'countdown') {
    const events: BashEvent[] = [];
    if (state.phaseTicks % TICK_HZ === 0) {
      events.push({ type: 'countdown', secondsLeft: COUNTDOWN_SECONDS - state.phaseTicks / TICK_HZ });
    }
    const phaseTicks = state.phaseTicks + 1;
    if (phaseTicks >= COUNTDOWN_TICKS) {
      events.push({ type: 'go' });
      return { state: { ...state, tick: state.tick + 1, phase: 'battle', phaseTicks: 0 }, events };
    }
    return { state: { ...state, tick: state.tick + 1, phaseTicks }, events };
  }
  return battleTick(state, intents);
}

interface Bump {
  a: string;
  b: string;
  x: number;
  y: number;
  impulse: number;
}

function battleTick(state: BashState, intents: readonly BashIntent[]): BashStepResult {
  const now = state.tick;
  const arena = state.arena;
  const cars: Car[] = state.cars.map((c) => ({ ...c }));
  const n = cars.length;
  let phase: BashPhase = state.phase;
  let phaseTicks = state.phaseTicks + 1;
  const line = phase === 'overtime' ? scaledLine(arena.line, overtimeScale(phaseTicks)) : state.line;
  const changed = new Set<number>();

  const drives: BashEvent[] = [];
  const bumps = new Map<number, Bump>();
  const kos: BashEvent[] = [];
  const respawns: BashEvent[] = [];
  const outs: number[] = [];
  const tail: BashEvent[] = [];

  // ---- intents ----
  for (const it of intents) {
    if (it.kind !== 'drive') continue;
    const i = cars.findIndex((c) => c.playerId === it.playerId);
    if (i < 0) continue;
    const r = applyDrive(cars[i]!, it.vx, it.vy, now);
    if (!r) continue;
    cars[i] = r.car;
    drives.push({ type: 'drive', playerId: it.playerId, vx: r.ix, vy: r.iy });
  }

  const isProtected = (c: Car): boolean => now < c.protectedUntil;
  const collidable = (c: Car): boolean => c.state === 'drive' && !isProtected(c);
  const touchingAtStart = new Set<number>();
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = cars[i]!;
      const b = cars[j]!;
      if (collidable(a) && collidable(b) && Math.hypot(b.x - a.x, b.y - a.y) <= 2 * CAR_RADIUS_MM + CONTACT_SLOP_MM) {
        touchingAtStart.add(i * 8 + j);
      }
    }
  }

  const knockOut = (i: number): void => {
    const c = cars[i]!;
    const by = c.lastHitBy !== null && c.lastHitBy !== c.playerId && now - c.lastHitTick <= KO_CREDIT_TICKS ? c.lastHitBy : null;
    if (by !== null) {
      const k = cars.findIndex((o) => o.playerId === by);
      if (k >= 0) cars[k] = { ...cars[k]!, kos: cars[k]!.kos + 1 };
    }
    const lives = phase === 'overtime' ? 0 : Math.max(0, c.lives - 1);
    const nrm = lineNormal(line, c.x, c.y);
    const vn = c.vx * nrm.nx + c.vy * nrm.ny;
    const push = vn < FALL_MIN_OUT_SPEED ? FALL_MIN_OUT_SPEED - vn : 0;
    cars[i] = {
      ...cars[i]!,
      state: 'falling',
      stateTicks: 0,
      lives,
      vx: c.vx + push * nrm.nx,
      vy: c.vy + push * nrm.ny,
      outTick: lives === 0 ? now : c.outTick,
    };
    changed.add(i);
    kos.push({ type: 'ko', playerId: c.playerId, by, x: c.x, y: c.y, livesLeft: lives });
  };

  // ---- motion, contacts, line ----
  const h = DT / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    for (const c of cars) {
      if (c.state === 'drive') integrate(c, h);
      else if (c.state === 'falling') integrate(c, h, FRICTION_LINEAR, 0);
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = cars[i]!;
        const b = cars[j]!;
        if (!collidable(a) || !collidable(b)) continue;
        const r = resolveContact(a, b);
        if (r.jn <= 0) continue;
        if (r.jn >= HIT_CREDIT_MIN_IMPULSE) {
          a.lastHitBy = b.playerId;
          a.lastHitTick = now;
          b.lastHitBy = a.playerId;
          b.lastHitTick = now;
        }
        const ca = capSpeed(a.vx, a.vy, MAX_SPEED);
        a.vx = ca.vx;
        a.vy = ca.vy;
        const cb = capSpeed(b.vx, b.vy, MAX_SPEED);
        b.vx = cb.vx;
        b.vy = cb.vy;
        const key = i * 8 + j;
        const prev = bumps.get(key);
        if (prev) prev.impulse = Math.max(prev.impulse, r.jn);
        else if (!touchingAtStart.has(key) || r.jn >= BUMP_RETOUCH_IMPULSE) {
          bumps.set(key, { a: a.playerId, b: b.playerId, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, impulse: r.jn });
        }
      }
    }
    for (let it = 0; it < POSITION_ITERATIONS; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = cars[i]!;
          const b = cars[j]!;
          if (collidable(a) && collidable(b) && separate(a, b)) moved = true;
        }
      }
      if (!moved) break;
    }
    for (let i = 0; i < n; i++) {
      const c = cars[i]!;
      if (c.state !== 'drive' || insideLine(line, c.x, c.y)) continue;
      if (isProtected(c)) {
        // Protected cars can't fall out: the line is a wall for them.
        const nrm = lineNormal(line, c.x, c.y);
        c.x = nrm.bx - nrm.nx * 1e-6;
        c.y = nrm.by - nrm.ny * 1e-6;
        if (!insideLine(line, c.x, c.y)) {
          c.x = (line.x0 + line.x1) / 2;
          c.y = (line.y0 + line.y1) / 2;
        }
        const vn = c.vx * nrm.nx + c.vy * nrm.ny;
        if (vn > 0) {
          c.vx -= (1 + WALL_RESTITUTION) * vn * nrm.nx;
          c.vy -= (1 + WALL_RESTITUTION) * vn * nrm.ny;
        }
      } else {
        knockOut(i);
      }
    }
  }

  // ---- state timers ----
  for (let i = 0; i < n; i++) {
    if (changed.has(i)) continue;
    const c = cars[i]!;
    const st = c.stateTicks + 1;
    if (c.state === 'falling' && st >= FALL_TICKS) {
      if (c.lives > 0) {
        cars[i] = { ...c, state: 'respawning', stateTicks: 0, vx: 0, vy: 0, spin: 0 };
      } else {
        cars[i] = { ...c, state: 'out', stateTicks: 0, vx: 0, vy: 0, spin: 0 };
        outs.push(i);
      }
    } else if (c.state === 'respawning' && st >= RESPAWN_DELAY_TICKS) {
      const p = safestSpawn(arena, line, cars, i);
      cars[i] = {
        ...c,
        state: 'drive',
        stateTicks: 0,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        spin: 0,
        angle: faceCentre(arena, p.x),
        protectedUntil: now + 1 + SPAWN_PROTECT_TICKS,
        nextInputTick: now + 1,
        lastHitBy: null,
      };
      respawns.push({ type: 'respawn', playerId: c.playerId, x: p.x, y: p.y });
    } else {
      cars[i] = { ...c, stateTicks: st };
    }
  }

  // ---- clock ----
  let clockTicks = state.clockTicks;
  let winner: string | null = null;
  let over = false;
  if (phase === 'battle') {
    clockTicks = Math.max(0, clockTicks - 1);
    if (clockTicks === 0) {
      const live = cars.filter((c) => c.state !== 'out' && c.lives > 0);
      const most = Math.max(0, ...live.map((c) => c.lives));
      const top = live.filter((c) => c.lives === most);
      if (top.length === 1) {
        over = true;
        winner = top[0]!.playerId;
      } else if (top.length === 0) {
        over = true;
      } else {
        const tied = new Set(top.map((c) => c.playerId));
        cars.forEach((c, i) => {
          if (c.state === 'out' || tied.has(c.playerId)) return;
          cars[i] = { ...c, state: 'out', stateTicks: 0, vx: 0, vy: 0, spin: 0, outTick: c.outTick ?? now };
          outs.push(i);
        });
        phase = 'overtime';
        phaseTicks = 0;
        tail.push({ type: 'overtime', players: top.map((c) => c.playerId) });
      }
    }
  }

  // ---- match end ----
  if (!over) {
    const left = cars.filter(contender);
    if (left.length <= (n >= 2 ? 1 : 0)) {
      over = true;
      const last = left[0];
      winner = last && last.lives > 0 ? last.playerId : null;
    }
  }
  const outEvents: BashEvent[] = outs.map((i) => ({ type: 'out', playerId: cars[i]!.playerId, place: placeOf(cars, i) }));
  let ranking: string[] = [];
  if (over) {
    phase = 'over';
    phaseTicks = 0;
    ranking = rankCars(cars);
    if (winner !== null) ranking = [winner, ...ranking.filter((id) => id !== winner)];
    tail.push({ type: 'matchEnd', winner, ranking });
  }

  const events: BashEvent[] = [
    ...drives,
    ...[...bumps.values()].map((b): BashEvent => ({ type: 'bump', ...b })),
    ...kos,
    ...respawns,
    ...outEvents,
    ...tail,
  ];
  return {
    state: {
      ...state,
      tick: now + 1,
      phase,
      phaseTicks,
      cars,
      line,
      clockTicks: phase === 'battle' ? clockTicks : 0,
      winner,
      ranking,
    },
    events,
  };
}
