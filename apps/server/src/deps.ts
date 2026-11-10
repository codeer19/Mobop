import { performance } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import * as sim from '@mobop/sim';
import type { Court, DeviceSlot, Intent, MatchOptions, SimState, StepResult } from '@mobop/sim';
import * as chase from '@mobop/chase-sim';
import type { ChaseIntent, ChaseState, ChaseStepResult, RunOptions, Track, TrackSlot } from '@mobop/chase-sim';
import * as bash from '@mobop/bash-sim';
import type {
  Arena,
  ArenaSlot,
  BashIntent,
  BashState,
  BashStepResult,
  CarColour,
  MatchOptions as BashMatchOptions,
} from '@mobop/bash-sim';

/** The subset of @mobop/sim the server calls. Injected so room logic can be tested with a fake. */
export interface SimApi {
  buildCourt(slots: readonly DeviceSlot[], opts?: { gapMm?: number }): Court;
  createMatch(court: Court, opts: MatchOptions): SimState;
  step(state: SimState, intents: readonly Intent[]): StepResult;
  setPaused(state: SimState, paused: boolean): SimState;
}

export const realSim: SimApi = {
  buildCourt: sim.buildCourt,
  createMatch: sim.createMatch,
  step: sim.step,
  setPaused: sim.setPaused,
};

/** The subset of @mobop/chase-sim the server calls (Ghost Chase). Injected like SimApi. */
export interface ChaseSimApi {
  buildTrack(slots: readonly TrackSlot[], opts?: { gapMm?: number }): Track;
  createRun(track: Track, opts: RunOptions): ChaseState;
  step(state: ChaseState, intents: readonly ChaseIntent[]): ChaseStepResult;
  setPaused(state: ChaseState, paused: boolean): ChaseState;
}

export const realChaseSim: ChaseSimApi = {
  buildTrack: chase.buildTrack,
  createRun: chase.createRun,
  step: chase.step,
  setPaused: chase.setPaused,
};

/** The subset of @mobop/bash-sim the server calls (Bumper Bash). Injected like SimApi. */
export interface BashSimApi {
  buildArena(slots: readonly ArenaSlot[], opts?: { gapMm?: number }): Arena;
  createMatch(
    arena: Arena,
    players: readonly { playerId: string; colour: CarColour }[],
    opts: BashMatchOptions,
  ): BashState;
  step(state: BashState, intents: readonly BashIntent[]): BashStepResult;
  setPaused(state: BashState, paused: boolean): BashState;
}

export const realBashSim: BashSimApi = {
  buildArena: bash.buildArena,
  createMatch: bash.createMatch,
  step: bash.step,
  setPaused: bash.setPaused,
};

/** Opaque timer handle (a NodeJS.Timeout for the system timers). */
export type TimerHandle = object;

export interface Timers {
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export const systemTimers: Timers = {
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms);
    return t;
  },
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Monotonic milliseconds. */
export type Clock = () => number;
export const systemClock: Clock = () => performance.now();

export interface Logger {
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
}

export const consoleLogger: Logger = {
  info: (msg, data) => console.log(`[server] ${msg}`, data ?? ''),
  warn: (msg, data) => console.warn(`[server] ${msg}`, data ?? ''),
};

export const silentLogger: Logger = { info: () => {}, warn: () => {} };

/** Randomness used by rooms (codes, tokens, ids, seeds). Injected for deterministic tests. */
export interface Random {
  /** n random bytes. */
  bytes(n: number): Uint8Array;
}

export const cryptoRandom: Random = { bytes: (n) => randomBytes(n) };

export const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

export const newSeatToken = (r: Random): string => toHex(r.bytes(16));
export const newPlayerId = (r: Random): string => `p_${toHex(r.bytes(8))}`;
export const newSeed = (r: Random): number => Buffer.from(r.bytes(4)).readUInt32LE(0);
