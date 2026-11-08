import {
  AIR_BOOSTS,
  COUNTDOWN_TICKS,
  DT,
  GRAVITY,
  LAG_HISTORY_TICKS,
  MATCH_SECONDS,
  MAX_SPEED,
  MAX_SUBSTEP_MM,
  MIN_SUBSTEPS,
  PLAYER_GRAVITY,
  PLAYER_RADIUS_MM,
  POINT_PAUSE_TICKS,
  POINTS_TO_WIN,
  SERVE_HEIGHT_FRACTION,
  SERVE_HOLD_TICKS,
  SERVE_OFFSET_MM,
  SPIN_DECAY,
  TICK_HZ,
} from './constants.js';
import { applyIntent, isAudibleBump, resolveContact, untangle } from './hit.js';
import { ballSubstep, slimeSubstep } from './physics.js';
import { nextRandom } from './rng.js';
import type {
  Ball,
  Court,
  CourtRect,
  Intent,
  MatchOptions,
  PlayerBody,
  SimEvent,
  SimState,
  StepResult,
  Team,
} from './types.js';

/**
 * CONTRACT. New match: score 0-0, phase 'countdown' (COUNTDOWN_TICKS), serving team chosen by the
 * seeded RNG, slimes on their start spots, ball parked at the serve point.
 * matchSeconds 0/undefined = no time limit; pointsToWin defaults to POINTS_TO_WIN.
 */
export function createMatch(court: Court, opts: MatchOptions): SimState {
  const r = nextRandom(opts.seed >>> 0);
  const serving: Team = r.value < 0.5 ? 0 : 1;
  const seconds = opts.matchSeconds ?? MATCH_SECONDS;
  const ptw = opts.pointsToWin ?? POINTS_TO_WIN;
  return {
    tick: 0,
    rng: r.rng,
    phase: 'countdown',
    phaseTicks: COUNTDOWN_TICKS,
    serveHoldTicks: 0,
    paused: false,
    court,
    ball: servePoint(court, serving),
    ballAngle: 0,
    ballSpin: 0,
    players: startPlayers(court),
    history: [],
    score: [0, 0],
    serving,
    touches: { team: null, count: 0 },
    lastHitBy: null,
    cooldownUntil: {},
    clockTicks: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * TICK_HZ) : 0,
    pointsToWin: Number.isFinite(ptw) && ptw >= 1 ? Math.floor(ptw) : POINTS_TO_WIN,
    goldenPoint: false,
    winner: null,
    mood: 'happy',
  };
}

/**
 * CONTRACT. Advance exactly one tick (DT). Pure: never mutates `state`, never reads the clock or
 * Math.random. Intents are applied in array order before physics; invalid ones are ignored silently.
 * When paused or in 'matchEnd', returns the same state (tick unchanged) and no events.
 */
export function step(state: SimState, intents: readonly Intent[]): StepResult {
  if (state.paused || state.phase === 'matchEnd') return { state, events: [] };
  const events: SimEvent[] = [];
  let next: SimState;
  switch (state.phase) {
    case 'countdown':
      next = stepCountdown(state, events);
      break;
    case 'point':
      next = stepPointPause(state, intents, events);
      break;
    case 'rally':
      next = stepRally(state, intents, events);
      break;
  }
  return { state: { ...next, tick: state.tick + 1 }, events };
}

/**
 * CONTRACT. Pause/resume (server, on disconnects). Resuming starts a COUNTDOWN_TICKS countdown with the
 * slimes back on their start spots and the ball at the serve point of the team that serves next.
 */
export function setPaused(state: SimState, paused: boolean): SimState {
  if (state.paused === paused) return { ...state };
  if (paused || state.phase === 'matchEnd') return { ...state, paused };
  return {
    ...state,
    paused: false,
    phase: 'countdown',
    phaseTicks: COUNTDOWN_TICKS,
    serveHoldTicks: 0,
    ball: servePoint(state.court, state.serving),
    ballSpin: 0,
    players: startPlayers(state.court),
    history: [],
    touches: { team: null, count: 0 },
    mood: 'happy',
  };
}

/** CONTRACT. Which team's half x lies in (x < netX -> 0). */
export function sideOf(court: Court, x: number): Team {
  return x < court.netX ? 0 : 1;
}

/** CONTRACT. The phone rect containing x, or null when x is in a gap between phones. */
export function rectAt(court: Court, x: number): CourtRect | null {
  return court.rects.find((r) => x >= r.x && x <= r.x + r.w) ?? null;
}

/** Start spot of a slime: centre of its own phone, standing on the floor, facing the net. */
export function startPlayer(court: Court, rect: CourtRect): PlayerBody {
  return {
    id: rect.playerId,
    team: rect.team,
    x: rect.x + rect.w / 2,
    y: court.floorY - PLAYER_RADIUS_MM,
    vx: 0,
    vy: 0,
    onGround: true,
    facing: rect.team === 0 ? 1 : -1,
    swingUntil: 0,
    swingDirX: 0,
    swingDirY: 0,
    swingPower: 0,
    noBumpUntil: 0,
    airBoostsLeft: AIR_BOOSTS,
  };
}

export function startPlayers(court: Court): PlayerBody[] {
  return court.rects.map((r) => startPlayer(court, r));
}

/**
 * Serve point: at rest, y = SERVE_HEIGHT_FRACTION * height, x = middle of the serving team's half.
 * If that middle falls in a gap between phones (a team of two phones), the ball moves to the centre of
 * the team's phone nearest to it (ties: the phone nearer the net), right above that phone's slime.
 */
export function servePoint(court: Court, team: Team): Ball {
  const lo = team === 0 ? 0 : court.netX;
  const hi = team === 0 ? court.netX : court.width;
  let x = (lo + hi) / 2;
  const r = rectAt(court, x);
  if (!r || r.team !== team) {
    let best: CourtRect | null = null;
    let bestScore = Infinity;
    for (const c of court.rects) {
      if (c.team !== team) continue;
      const cx = c.x + c.w / 2;
      const score = Math.abs(cx - x) * 1e6 + Math.abs(cx - court.netX);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) x = best.x + best.w / 2;
  }
  // Off the slime's centre line, so an untouched serve rolls off its head toward the net instead of
  // balancing on top forever.
  x += (team === 0 ? 1 : -1) * SERVE_OFFSET_MM;
  return { x, y: SERVE_HEIGHT_FRACTION * court.height, vx: 0, vy: 0 };
}

/** First to `pointsToWin` wins (no win-by-2). */
export function isWin(own: number, pointsToWin: number = POINTS_TO_WIN): boolean {
  return own >= pointsToWin;
}

function stepCountdown(state: SimState, events: SimEvent[]): SimState {
  if (state.phaseTicks > 0 && state.phaseTicks % TICK_HZ === 0) {
    events.push({ type: 'countdown', secondsLeft: state.phaseTicks / TICK_HZ });
  }
  const left = state.phaseTicks - 1;
  if (left <= 0) return startRally(state, events);
  return { ...state, phaseTicks: left };
}

/** During the point pause the ball rests on the floor; slimes may still hop around (no ball contact). */
function stepPointPause(state: SimState, intents: readonly Intent[], events: SimEvent[]): SimState {
  const left = state.phaseTicks - 1;
  if (left <= 0) return startRally(state, events);
  const players = state.players.map((p) => ({ ...p }));
  const cooldownUntil = { ...state.cooldownUntil };
  applyIntents(state, players, cooldownUntil, intents, events);
  const n = substepCount(0, players);
  const h = DT / n;
  for (let i = 0; i < n; i++) moveSlimes(state.court, players, h, events);
  return { ...state, phaseTicks: left, players, cooldownUntil, ballSpin: decaySpin(state.ballSpin) };
}

/** Slimes back to their start spots; the ball hangs at the serving team's serve point, then drops. */
function startRally(state: SimState, events: SimEvent[]): SimState {
  events.push({ type: 'serve', team: state.serving });
  return {
    ...state,
    phase: 'rally',
    phaseTicks: 0,
    serveHoldTicks: SERVE_HOLD_TICKS,
    ball: servePoint(state.court, state.serving),
    ballSpin: 0,
    players: startPlayers(state.court),
    history: [],
    touches: { team: null, count: 0 },
    lastHitBy: null,
    mood: 'happy',
  };
}

function applyIntents(
  s: SimState,
  players: PlayerBody[],
  cooldownUntil: Record<string, number>,
  intents: readonly Intent[],
  events: SimEvent[],
): void {
  for (const intent of intents) {
    const p = players.find((q) => q.id === intent.playerId);
    if (!p) continue;
    applyIntent(p, intent, s.tick, cooldownUntil, events);
  }
}

/**
 * Enough substeps that ball and slimes move at most MAX_SUBSTEP_MM relative to each other. Swipes are
 * applied before this is computed, so the slime speeds already include this tick's impulses (at most
 * PLAYER_MAX_SPEED; a long fall can be a bit faster, which the current speed covers). Contacts never
 * speed a slime up within a tick.
 */
function substepCount(ballSpeed: number, players: readonly PlayerBody[]): number {
  let slime = 0;
  for (const p of players) slime = Math.max(slime, Math.sqrt(p.vx * p.vx + p.vy * p.vy));
  // the ball can be hit or bumped up to MAX_SPEED mid-tick, so budget for that
  const rel = Math.max(ballSpeed, MAX_SPEED) + slime + (GRAVITY + PLAYER_GRAVITY) * DT;
  return Math.max(MIN_SUBSTEPS, Math.ceil((rel * DT) / MAX_SUBSTEP_MM));
}

function moveSlimes(court: Court, players: PlayerBody[], h: number, events: SimEvent[]): void {
  for (const p of players) slimeSubstep(court, p, h, events);
}

function decaySpin(spin: number): number {
  const s = spin * Math.max(0, 1 - SPIN_DECAY * DT);
  return Math.abs(s) < 1e-4 ? 0 : s;
}

function wrapAngle(a: number): number {
  const t = 2 * Math.PI;
  const r = a % t;
  return r < 0 ? r + t : r;
}

function other(t: Team): Team {
  return t === 0 ? 1 : 0;
}

function stepRally(s: SimState, intents: readonly Intent[], events: SimEvent[]): SimState {
  const court = s.court;
  const players = s.players.map((p) => ({ ...p }));
  const cooldownUntil = { ...s.cooldownUntil };
  const ball: Ball = { ...s.ball };
  let spin = s.ballSpin;
  let touches = { ...s.touches };
  let lastHitBy = s.lastHitBy;
  let hold = s.serveHoldTicks;
  const heldAtStart = hold > 0;

  applyIntents(s, players, cooldownUntil, intents, events);

  const n = substepCount(Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy), players);
  const h = DT / n;
  const bumped = new Set<string>();
  let floorX: number | null = null;

  for (let i = 0; i < n && floorX === null; i++) {
    moveSlimes(court, players, h, events);
    const tieSide: -1 | 1 = touches.team === 1 ? -1 : 1;
    for (let k = 0; k < players.length; k++) {
      const p = players[k]!;
      const contactEvents: SimEvent[] = [];
      const c = resolveContact(court, p, ball, spin, s.tick, tieSide, contactEvents);
      for (const ev of contactEvents) {
        events.push(ev);
        if (ev.type === 'cross') touches = { team: null, count: 0 };
      }
      if (!c) continue;
      hold = 0; // any slime touch releases the serve hold
      spin = c.spin;
      if (c.kind === 'hit') {
        touches = touches.team === p.team ? { team: p.team, count: touches.count + 1 } : { team: p.team, count: 1 };
        lastHitBy = p.id;
        events.push({ type: 'hit', playerId: p.id, team: p.team, x: ball.x, y: ball.y, power: p.swingPower, touch: touches.count });
      } else if (isAudibleBump(c) && !bumped.has(p.id)) {
        bumped.add(p.id);
        events.push({ type: 'bump', playerId: p.id, x: ball.x, y: ball.y });
      }
    }
    // teammates can share space: a ball squeezed between two slimes must not stay inside either
    if (players.length > 1) {
      const untangleEvents: SimEvent[] = [];
      untangle(court, players, ball, tieSide, untangleEvents);
      for (const ev of untangleEvents) {
        events.push(ev);
        if (ev.type === 'cross') touches = { team: null, count: 0 };
      }
    }
    if (hold === 0) {
      const tie: -1 | 1 = touches.team === 1 ? -1 : 1;
      const physEvents: SimEvent[] = [];
      floorX = ballSubstep(court, ball, h, tie, physEvents);
      for (const ev of physEvents) {
        events.push(ev);
        if (ev.type === 'cross') touches = { team: null, count: 0 };
      }
    }
  }
  if (hold > 0) hold -= 1;
  spin = decaySpin(spin);
  const history = [...s.history, s.ball].slice(-LAG_HISTORY_TICKS);

  const base: SimState = {
    ...s,
    serveHoldTicks: hold,
    ball,
    ballSpin: spin,
    ballAngle: wrapAngle(s.ballAngle + spin * DT),
    players,
    history,
    touches,
    lastHitBy,
    cooldownUntil,
    mood: 'happy',
  };

  if (floorX !== null) return awardFloorPoint(base, floorX, events);

  // optional match clock: runs only while the ball is in play (not during the serve hold)
  if (s.clockTicks > 0 && !heldAtStart) {
    const clockTicks = s.clockTicks - 1;
    if (clockTicks === 0) {
      if (s.score[0] !== s.score[1]) return endMatch({ ...base, clockTicks }, s.score[0] > s.score[1] ? 0 : 1, events);
      // tie when time runs out: the next point wins
      return { ...base, clockTicks, pointsToWin: Math.max(s.score[0], s.score[1]) + 1 };
    }
    return { ...base, clockTicks };
  }
  return base;
}

function awardFloorPoint(s: SimState, floorX: number, events: SimEvent[]): SimState {
  const landed = sideOf(s.court, floorX);
  const scorer = other(landed);
  events.push({ type: 'floor', x: floorX, team: landed });
  const score: [number, number] = [s.score[0], s.score[1]];
  score[scorer] += 1;
  events.push({ type: 'point', scorer, reason: 'floor', score: [score[0], score[1]] });
  const next: SimState = {
    ...s,
    score,
    serving: landed,
    ball: { ...s.ball, vx: 0, vy: 0 },
    ballSpin: 0,
    serveHoldTicks: 0,
  };
  if (isWin(score[scorer], s.pointsToWin)) return endMatch(next, scorer, events);
  return { ...next, phase: 'point', phaseTicks: POINT_PAUSE_TICKS };
}

function endMatch(s: SimState, winner: Team, events: SimEvent[]): SimState {
  events.push({ type: 'matchEnd', winner, score: [s.score[0], s.score[1]] });
  return { ...s, phase: 'matchEnd', phaseTicks: 0, serveHoldTicks: 0, winner, ball: { ...s.ball, vx: 0, vy: 0 } };
}
