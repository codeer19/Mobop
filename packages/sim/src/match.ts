import {
  ANGRY_TICKS,
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  HIT_COOLDOWN_TICKS,
  LAG_HISTORY_TICKS,
  MATCH_SECONDS,
  MAX_TOUCHES,
  POINT_CAP,
  POINT_PAUSE_TICKS,
  POINTS_TO_WIN,
  POWER_HIT_SPEED,
  SAD_MOOD_TICKS,
  SERVE_HEIGHT_FRACTION,
  SERVE_HOLD_TICKS,
  SERVE_TOSS_SPEED,
  SHOCK_HEIGHT_MM,
  SHOCK_SPEED,
  TICK_HZ,
  WIN_BY,
} from './constants.js';
import { cooldownEnd, hitVelocity, isValidHit } from './hit.js';
import { stepBall } from './physics.js';
import { nextRandom } from './rng.js';
import type {
  Ball,
  Court,
  CourtRect,
  Intent,
  MatchOptions,
  PointReason,
  SimEvent,
  SimState,
  StepResult,
  Team,
} from './types.js';

/**
 * CONTRACT (implementation: game-engineer).
 * New match: score 0-0, phase 'countdown' (COUNTDOWN_TICKS), serving team chosen by the seeded RNG,
 * ball parked at the serve point, clock = matchSeconds * TICK_HZ.
 */
export function createMatch(court: Court, opts: MatchOptions): SimState {
  const r = nextRandom(opts.seed >>> 0);
  const serving: Team = r.value < 0.5 ? 0 : 1;
  return {
    tick: 0,
    rng: r.rng,
    phase: 'countdown',
    phaseTicks: COUNTDOWN_TICKS,
    serveHoldTicks: 0,
    paused: false,
    court,
    ball: servePoint(court, serving),
    history: [],
    score: [0, 0],
    serving,
    touches: { team: null, count: 0 },
    lastHitBy: null,
    cooldownUntil: {},
    clockTicks: Math.max(0, Math.round((opts.matchSeconds ?? MATCH_SECONDS) * TICK_HZ)),
    pointsToWin: opts.pointsToWin ?? POINTS_TO_WIN,
    goldenPoint: false,
    winner: null,
    mood: 'mischievous',
  };
}

/**
 * CONTRACT. Advance exactly one tick (DT). Pure: never mutates `state`, never reads the clock or Math.random.
 * Intents are applied in array order before physics. Invalid intents (ball not over the hitter's phone,
 * cooldown, wrong phase, the receiving team during the serve hold) are ignored silently. When state.paused or phase === 'matchEnd', returns the
 * same state values with tick unchanged and no events.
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
      next = stepPointPause(state, events);
      break;
    case 'rally':
      next = stepRally(state, intents, events);
      break;
  }
  return { state: { ...next, tick: state.tick + 1 }, events };
}

/** CONTRACT. Pause/resume (used by the server on disconnects). Resuming starts a COUNTDOWN_TICKS countdown. */
export function setPaused(state: SimState, paused: boolean): SimState {
  if (state.paused === paused) return { ...state };
  if (paused || state.phase === 'matchEnd') return { ...state, paused };
  // Resume: the interrupted rally (if any) is replayed with a fresh serve after the countdown.
  return {
    ...state,
    paused: false,
    phase: 'countdown',
    phaseTicks: COUNTDOWN_TICKS,
    serveHoldTicks: 0,
    ball: servePoint(state.court, state.serving),
    history: [],
    touches: { team: null, count: 0 },
    mood: 'mischievous',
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

/**
 * Serve point: at rest, y = SERVE_HEIGHT_FRACTION * height, x = middle of the serving team's half.
 * If that middle falls in a gap between phones (e.g. a team of two phones), the ball would be
 * unhittable, so it moves to the centre of the team's phone nearest to it (ties: the phone nearer the net).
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
  return { x, y: SERVE_HEIGHT_FRACTION * court.height, vx: 0, vy: 0 };
}

function stepCountdown(state: SimState, events: SimEvent[]): SimState {
  if (state.phaseTicks > 0 && state.phaseTicks % TICK_HZ === 0) {
    events.push({ type: 'countdown', secondsLeft: state.phaseTicks / TICK_HZ });
  }
  const left = state.phaseTicks - 1;
  if (left <= 0) return startRally(state, events);
  return { ...state, phaseTicks: left, mood: 'mischievous' };
}

function stepPointPause(state: SimState, events: SimEvent[]): SimState {
  const left = state.phaseTicks - 1;
  if (left <= 0) return startRally(state, events);
  const elapsed = POINT_PAUSE_TICKS - left;
  const mood = state.mood === 'sad' && elapsed < SAD_MOOD_TICKS ? 'sad' : 'excited';
  return { ...state, phaseTicks: left, mood };
}

/**
 * The rally starts with Bloop waiting at rest at the serve point for SERVE_HOLD_TICKS. A valid hit by
 * a serving-team player serves; otherwise it is tossed up automatically when the hold runs out.
 */
function startRally(state: SimState, events: SimEvent[]): SimState {
  events.push({ type: 'serve', team: state.serving });
  return {
    ...state,
    phase: 'rally',
    phaseTicks: 0,
    serveHoldTicks: SERVE_HOLD_TICKS,
    ball: servePoint(state.court, state.serving),
    history: [],
    touches: { team: null, count: 0 },
    lastHitBy: null,
    mood: 'mischievous',
  };
}

/** Mutable working copy used inside one rally tick; every nested object is a fresh copy. */
interface Work {
  s: SimState;
  ball: Ball;
  score: [number, number];
  touches: { team: Team | null; count: number };
  cooldownUntil: Record<string, number>;
  phase: SimState['phase'];
  phaseTicks: number;
  serving: Team;
  lastHitBy: string | null;
  clockTicks: number;
  goldenPoint: boolean;
  winner: Team | null;
  mood: SimState['mood'];
}

function stepRally(s: SimState, intents: readonly Intent[], events: SimEvent[]): SimState {
  const w: Work = {
    s,
    ball: { ...s.ball },
    score: [s.score[0], s.score[1]],
    touches: { ...s.touches },
    cooldownUntil: { ...s.cooldownUntil },
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    serving: s.serving,
    lastHitBy: s.lastHitBy,
    clockTicks: s.clockTicks,
    goldenPoint: s.goldenPoint,
    winner: s.winner,
    mood: s.mood,
  };
  let angry = s.mood === 'angry';
  /** > 0 while Bloop waits at the serve point. */
  let hold = s.serveHoldTicks;

  for (const intent of intents) {
    if (w.phase !== 'rally') break;
    if (!isValidHit(s, intent, w.cooldownUntil)) continue;
    const rect = s.court.rects.find((r) => r.playerId === intent.playerId)!;
    // While waiting for the serve, only the serving team can hit; that hit is the serve.
    if (hold > 0 && rect.team !== s.serving) continue;
    hold = 0;
    const v = hitVelocity(intent, w.ball, s.court);
    w.ball = { ...w.ball, vx: v.vx, vy: v.vy };
    w.cooldownUntil[intent.playerId] = cooldownEnd(s.tick);
    w.lastHitBy = intent.playerId;
    w.touches = w.touches.team === rect.team ? { team: rect.team, count: w.touches.count + 1 } : { team: rect.team, count: 1 };
    const power = Math.sqrt(v.vx * v.vx + v.vy * v.vy);
    angry = power >= POWER_HIT_SPEED;
    events.push({
      type: 'hit',
      playerId: intent.playerId,
      team: rect.team,
      x: w.ball.x,
      y: w.ball.y,
      power,
      touch: w.touches.count,
    });
    if (w.touches.count > MAX_TOUCHES) awardPoint(w, other(rect.team), 'fault', events);
  }

  const history = [...s.history, s.ball].slice(-LAG_HISTORY_TICKS);

  if (w.phase === 'rally' && hold > 0) {
    // Waiting for the serve: Bloop hangs at rest (no gravity) and the match clock is stopped.
    hold -= 1;
    if (hold === 0) w.ball = { ...w.ball, vx: 0, vy: -SERVE_TOSS_SPEED };
    return {
      ...s,
      serveHoldTicks: hold,
      history,
      cooldownUntil: w.cooldownUntil,
      mood: 'mischievous',
      ball: w.ball,
    };
  }

  if (w.phase === 'rally') {
    const tieSide: -1 | 1 = w.touches.team === 1 ? -1 : 1;
    const physEvents: SimEvent[] = [];
    const res = stepBall(s.court, w.ball, tieSide, physEvents);
    w.ball = res.ball;
    for (const ev of physEvents) {
      events.push(ev);
      if (ev.type === 'cross') w.touches = { team: null, count: 0 };
    }
    if (res.floorX !== null) {
      const landed = sideOf(s.court, res.floorX);
      events.push({ type: 'floor', x: res.floorX, team: landed });
      awardPoint(w, other(landed), 'floor', events);
    }
  }

  if (w.phase === 'rally') {
    if (w.clockTicks > 0) w.clockTicks -= 1;
    if (w.clockTicks === 0 && !w.goldenPoint) {
      if (w.score[0] !== w.score[1]) {
        endMatch(w, w.score[0] > w.score[1] ? 0 : 1, events);
      } else {
        w.goldenPoint = true;
        events.push({ type: 'goldenPoint' });
      }
    }
  }

  if (w.phase === 'rally') w.mood = rallyMood(s, w, angry);

  return {
    ...s,
    phase: w.phase,
    phaseTicks: w.phaseTicks,
    serveHoldTicks: 0,
    ball: w.ball,
    history,
    score: w.score,
    serving: w.serving,
    touches: w.touches,
    lastHitBy: w.lastHitBy,
    cooldownUntil: w.cooldownUntil,
    clockTicks: w.clockTicks,
    goldenPoint: w.goldenPoint,
    winner: w.winner,
    mood: w.mood,
  };
}

function rallyMood(s: SimState, w: Work, angry: boolean): SimState['mood'] {
  if (angry && w.lastHitBy !== null) {
    const until = w.cooldownUntil[w.lastHitBy];
    const hitTick = until === undefined ? -Infinity : until - HIT_COOLDOWN_TICKS;
    if (s.tick + 1 - hitTick <= ANGRY_TICKS) return 'angry';
  }
  const gapToFloor = s.court.floorY - (w.ball.y + BALL_RADIUS_MM);
  if (w.ball.vy > SHOCK_SPEED && gapToFloor <= SHOCK_HEIGHT_MM) return 'shocked';
  return 'happy';
}

function awardPoint(w: Work, scorer: Team, reason: PointReason, events: SimEvent[]): void {
  w.score[scorer] += 1;
  events.push({ type: 'point', scorer, reason, score: [w.score[0], w.score[1]] });
  w.ball = { ...w.ball, vx: 0, vy: 0 };
  w.serving = other(scorer);
  if (isWin(w.score[scorer], w.score[other(scorer)], w.goldenPoint, w.s.pointsToWin)) {
    endMatch(w, scorer, events);
    return;
  }
  w.phase = 'point';
  w.phaseTicks = POINT_PAUSE_TICKS;
  w.mood = reason === 'floor' ? 'sad' : 'excited';
}

/**
 * First to `pointsToWin` with a WIN_BY lead; reaching the cap wins outright (cap = POINT_CAP, or
 * pointsToWin itself when that is higher); in golden point any point wins.
 */
export function isWin(own: number, opp: number, goldenPoint: boolean, pointsToWin: number = POINTS_TO_WIN): boolean {
  if (goldenPoint) return true;
  if (own >= Math.max(POINT_CAP, pointsToWin)) return true;
  return own >= pointsToWin && own - opp >= WIN_BY;
}

function endMatch(w: Work, winner: Team, events: SimEvent[]): void {
  w.phase = 'matchEnd';
  w.phaseTicks = 0;
  w.winner = winner;
  w.mood = 'excited';
  w.ball = { ...w.ball, vx: 0, vy: 0 };
  events.push({ type: 'matchEnd', winner, score: [w.score[0], w.score[1]] });
}

function other(t: Team): Team {
  return t === 0 ? 1 : 0;
}
