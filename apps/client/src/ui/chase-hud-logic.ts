import { scoreMetres, slotAt, wrapX, type Track } from '@mobop/chase-sim';
import { countdownShown, phoneRole, type CountdownShown } from '../game/chase-view.js';
import type { ChaseFrame } from '../net/contract.js';

/** HUD distance digits: whole metres, at least 4 digits ("0123"). */
export function distanceDigits(distanceMm: number): string {
  return String(Math.max(0, scoreMetres(distanceMm))).padStart(4, '0');
}

/** Game over numbers: "1,284". */
export function formatMetres(distanceMm: number): string {
  return Math.max(0, scoreMetres(distanceMm)).toLocaleString('en-US');
}

export const LOCAL_BEST_KEY = 'mobop.chase.best';

/** This phone's best distance (mm) from localStorage, 0 when absent or unreadable. */
export function readLocalBest(storage: Pick<Storage, 'getItem'> | null): number {
  try {
    const v = Number(storage?.getItem(LOCAL_BEST_KEY) ?? '');
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

/** Stores max(stored, distance); returns the new best. */
export function recordLocalBest(storage: Pick<Storage, 'getItem' | 'setItem'> | null, distanceMm: number): number {
  const best = Math.max(readLocalBest(storage), Number.isFinite(distanceMm) ? distanceMm : 0);
  try {
    storage?.setItem(LOCAL_BEST_KEY, String(Math.round(best)));
  } catch {
    // private mode: keep it for this screen only
  }
  return best;
}

/**
 * 1-based phone where the ghost tripped. The crash event's slot when this phone saw it; otherwise derived
 * from the newest authoritative frame (the obstacle it hit, or the ghost), so every phone says the same.
 */
export function crashPhone(latest: Pick<ChaseFrame, 'crashedInto' | 'obstacles' | 'ghost'> | null, track: Track | null, eventSlot: number | null): number | null {
  if (eventSlot !== null) return eventSlot + 1;
  if (!latest || !track) return null;
  const o = latest.crashedInto !== null ? latest.obstacles.find((q) => q.id === latest.crashedInto) : undefined;
  return slotAt(track, wrapX(track, o?.x ?? latest.ghost.x)) + 1;
}

export interface HudState {
  digits: string;
  active: boolean;
  nextUp: boolean;
  countdown: CountdownShown;
}

export const EMPTY_HUD: HudState = { digits: '0000', active: false, nextUp: false, countdown: null };

/** HUD values from the frame the scene drew last (polled at <= 10 Hz). */
export function hudState(frame: ChaseFrame | null, slot: number | null, phones: number): HudState {
  if (!frame) return EMPTY_HUD;
  const role = phoneRole(frame, slot, phones);
  return { digits: distanceDigits(frame.distance), active: role.active, nextUp: role.nextUp, countdown: countdownShown(frame) };
}

export function sameHud(a: HudState, b: HudState): boolean {
  return a.digits === b.digits && a.active === b.active && a.nextUp === b.nextUp && a.countdown === b.countdown;
}

/** "3 of 4 phones want to play again"; null when nobody else votes (solo). */
export function playAgainText(votes: number, voters: number): string | null {
  return voters > 1 ? `${votes} of ${voters} phones want to play again` : null;
}

/** The phones' order for the lobby / arrange row: 1..N in join order (slot order). */
export function phoneOrder(players: readonly { id: string; slot: number }[], meId: string | null): { id: string; n: number; you: boolean }[] {
  return [...players].sort((a, b) => a.slot - b.slot).map((p, i) => ({ id: p.id, n: i + 1, you: p.id === meId }));
}

export interface IntervalTimers {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

/** Calls `fn` every `ms` until the returned stop() (the HUD polls the drawn frame at <= 10 Hz). */
export function startPoll(fn: () => void, ms: number, timers: IntervalTimers): () => void {
  const id = timers.setInterval(fn, ms);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    timers.clearInterval(id);
  };
}
