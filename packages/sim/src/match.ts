import type { Court, CourtRect, Intent, MatchOptions, SimState, StepResult, Team } from './types.js';

/**
 * CONTRACT (implementation: game-engineer).
 * New match: score 0-0, phase 'countdown' (COUNTDOWN_TICKS), serving team chosen by the seeded RNG,
 * ball parked at the serve point, clock = matchSeconds * TICK_HZ.
 */
export function createMatch(court: Court, opts: MatchOptions): SimState {
  void court;
  void opts;
  throw new Error('createMatch: not implemented');
}

/**
 * CONTRACT. Advance exactly one tick (DT). Pure: never mutates `state`, never reads the clock or Math.random.
 * Intents are applied in array order before physics. Invalid intents (wrong phone, too far from the ball,
 * cooldown, wrong phase) are ignored silently. When state.paused or phase === 'matchEnd', returns the
 * same state values with tick unchanged and no events.
 */
export function step(state: SimState, intents: readonly Intent[]): StepResult {
  void state;
  void intents;
  throw new Error('step: not implemented');
}

/** CONTRACT. Pause/resume (used by the server on disconnects). Resuming starts a COUNTDOWN_TICKS countdown. */
export function setPaused(state: SimState, paused: boolean): SimState {
  void state;
  void paused;
  throw new Error('setPaused: not implemented');
}

/** CONTRACT. Which team's half x lies in (x < netX -> 0). */
export function sideOf(court: Court, x: number): Team {
  void court;
  void x;
  throw new Error('sideOf: not implemented');
}

/** CONTRACT. The phone rect containing x, or null when x is in a gap between phones. */
export function rectAt(court: Court, x: number): CourtRect | null {
  void court;
  void x;
  throw new Error('rectAt: not implemented');
}
