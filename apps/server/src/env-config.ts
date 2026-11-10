import { POINTS_TO_WIN } from '@mobop/sim';
import type { BashOverrides, MatchOverrides } from './room.js';

/** Dev/test overrides read from the environment. Every value is a validated integer or absent. */
export interface EnvOverrides {
  holdMs?: number;
  match?: MatchOverrides;
  /** Bumper Bash: BASH_SECONDS (match length before overtime), BASH_LIVES. */
  bash?: BashOverrides;
}

export type EnvSource = Readonly<Record<string, string | undefined>>;

interface IntSpec {
  min: number;
  max: number;
}

/** Ranges keep a typo from producing a never-ending match or an instant seat loss. */
export const ENV_LIMITS = {
  HOLD_MS: { min: 1_000, max: 600_000 },
  POINTS_TO_WIN: { min: 1, max: 99 },
  MATCH_SECONDS: { min: 5, max: 3_600 },
  BASH_SECONDS: { min: 5, max: 3_600 },
  BASH_LIVES: { min: 1, max: 9 },
} as const satisfies Record<string, IntSpec>;

export type EnvName = keyof typeof ENV_LIMITS;

/**
 * Parse HOLD_MS, POINTS_TO_WIN, MATCH_SECONDS (Slime Volley), BASH_SECONDS and BASH_LIVES (Bumper Bash). Unset or empty means "use the default".
 * Anything else that is not a decimal integer in range is reported in `errors` and ignored.
 */
export function parseEnvOverrides(env: EnvSource): { overrides: EnvOverrides; errors: string[] } {
  const errors: string[] = [];
  const read = (name: EnvName): number | undefined => {
    const raw = env[name]?.trim();
    if (raw === undefined || raw === '') return undefined;
    const { min, max } = ENV_LIMITS[name];
    if (!/^\d+$/.test(raw)) {
      errors.push(`${name}=${JSON.stringify(raw)} is not an integer; using the default`);
      return undefined;
    }
    const n = Number.parseInt(raw, 10);
    if (n < min || n > max) {
      errors.push(`${name}=${n} is outside ${min}..${max}; using the default`);
      return undefined;
    }
    return n;
  };

  const overrides: EnvOverrides = {};
  const holdMs = read('HOLD_MS');
  const pointsToWin = read('POINTS_TO_WIN');
  const matchSeconds = read('MATCH_SECONDS');
  if (holdMs !== undefined) overrides.holdMs = holdMs;
  if (pointsToWin !== undefined || matchSeconds !== undefined) {
    overrides.match = {};
    if (pointsToWin !== undefined) overrides.match.pointsToWin = pointsToWin;
    if (matchSeconds !== undefined) overrides.match.matchSeconds = matchSeconds;
  }
  const bashSeconds = read('BASH_SECONDS');
  const bashLives = read('BASH_LIVES');
  if (bashSeconds !== undefined || bashLives !== undefined) {
    overrides.bash = {};
    if (bashSeconds !== undefined) overrides.bash.matchSeconds = bashSeconds;
    if (bashLives !== undefined) overrides.bash.lives = bashLives;
  }
  return { overrides, errors };
}

/**
 * The match rules every room uses (gameplay-rules.md v2): first to POINTS_TO_WIN from the sim
 * (default 5) unless the env overrides it; no time limit unless MATCH_SECONDS is set.
 */
export function matchConfig(overrides: EnvOverrides): MatchOverrides & { pointsToWin: number } {
  return {
    pointsToWin: overrides.match?.pointsToWin ?? POINTS_TO_WIN,
    ...(overrides.match?.matchSeconds !== undefined ? { matchSeconds: overrides.match.matchSeconds } : {}),
  };
}
