import { expect } from '@playwright/test';
import { PLAY_BUTTON, sleep, type GameKey, type Phone } from './phone.js';
import { carNow, driveOut, evs, latest, waitEvent, waitSnap, type BashRoom } from './bash.js';

export interface HudTagInfo {
  out: string | null;
  lives: string | null;
  text: string;
}

/** The player tags of the Bumper Bash HUD on one phone (left to right). */
export function hudTags(p: Phone): Promise<HudTagInfo[]> {
  return p.page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="bash-tag"]')].map((e) => ({
      out: e.getAttribute('data-out'),
      lives: e.getAttribute('data-lives'),
      text: ((e as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
}

export interface ResultsInfo {
  banner: string;
  subtitle: string;
  matchTime: string;
  rows: { text: string; kos: string }[];
  hasWinnerCar: boolean;
}

/** What the Bumper Bash results screen shows on one phone. */
export function readResults(p: Phone): Promise<ResultsInfo> {
  return p.page.evaluate(() => {
    const txt = (id: string): string => ((document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null)?.innerText ?? '').replace(/\s+/g, ' ').trim();
    return {
      banner: txt('bash-results-banner'),
      subtitle: txt('bash-results-subtitle'),
      matchTime: txt('bash-match-time'),
      rows: [...document.querySelectorAll('[data-testid="bash-rank-row"]')].map((r) => ({
        text: ((r as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim(),
        kos: (r.querySelector('[data-testid="bash-rank-kos"]')?.textContent ?? '').trim(),
      })),
      hasWinnerCar: document.querySelector('[data-testid="bash-winner-car"]') !== null,
    };
  });
}

export async function waitResults(phones: readonly Phone[], timeout = 30_000): Promise<void> {
  await Promise.all(phones.map((p) => p.tid('screen-bash-results').waitFor({ timeout })));
}

/**
 * Knocks car `i` out of the match: drive it off the rim, wait for its respawn and for the end of its spawn
 * protection, drive it off again, wait for the `out` event. Returns the events seen (ko, respawn, out) with arrival times.
 */
export async function eliminate(b: BashRoom, i: number, fromWall = Date.now()): Promise<{ ko1: number; ko2: number; respawnTick: number; outTick: number }> {
  const id = b.ids[i]!;
  const ko1 = await driveOut(b, i);
  expect(ko1, `car ${i}: first knockout`).not.toBeNull();
  const resp = await waitEvent(b, 'respawn', (e) => e.playerId === id, fromWall, 10_000);
  await waitSnap(b, (s) => s.cars[i]!.state === 'drive' && !s.cars[i]!.protected, 10_000, `car ${i} unprotected after respawn`);
  const ko2 = await driveOut(b, i);
  expect(ko2, `car ${i}: second knockout`).not.toBeNull();
  const out = await waitEvent(b, 'out', (e) => e.playerId === id, fromWall, 10_000);
  return { ko1: ko1!.tick, ko2: ko2!.tick, respawnTick: resp.tick, outTick: out.tick };
}

/** First tick (from the snapshots after `fromTick`) at which `pred(car)` holds, or null. */
export function firstTick(b: BashRoom, i: number, fromTick: number, pred: (c: ReturnType<typeof carNow>) => boolean): number | null {
  const s = latest(b);
  if (!s) return null;
  for (const p of b.phones[0]!.bashSnaps) {
    const snap = p.payload as { tick: number; cars: ReturnType<typeof carNow>[] };
    if (snap.tick >= fromTick && pred(snap.cars[i]!)) return snap.tick;
  }
  return null;
}

/** Counts of every event type the phone received at or after `fromWall`. */
export function eventCounts(p: Phone, fromWall = 0): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of p.bashEvents()) if (e.t >= fromWall) out[e.ev.type] = (out[e.ev.type] ?? 0) + 1;
  return out;
}

/** A stable key of one server event for cross-phone comparison. */
export const eventKey = (e: { tick: number; ev: unknown }): string => `${e.tick}:${JSON.stringify(e.ev)}`;

export { evs, sleep };

// ---------------------------------------------------------------- navigation inside one page session (no reload)

async function nameIfAsked(p: Phone): Promise<void> {
  if (await p.tid('name-input').isVisible().catch(() => false)) {
    await p.tid('name-input').fill(p.label);
    await p.tid('btn-name-ok').click();
  }
}

/** From the arcade home screen: the game card PLAY -> CREATE ROOM -> lobby, without reloading the page. Returns the room code. */
export async function createFromHome(p: Phone, game: GameKey): Promise<string> {
  await p.tid('screen-home').waitFor();
  await p.tid(PLAY_BUTTON[game]).click();
  await p.tid('btn-create').click();
  await Promise.race([p.tid('name-input').waitFor(), p.tid('screen-lobby').waitFor()]);
  await nameIfAsked(p);
  await p.tid('screen-lobby').waitFor();
  return p.lobbyCode();
}

/** From the arcade home screen: the game card PLAY -> typed code -> JOIN ROOM -> lobby, without reloading the page. */
export async function joinFromHome(p: Phone, code: string, game: GameKey): Promise<void> {
  await p.tid('screen-home').waitFor();
  await p.tid(PLAY_BUTTON[game]).click();
  await p.tid('code-input').fill(code);
  await p.tid('btn-join').click();
  await nameIfAsked(p);
  await p.tid('screen-lobby').waitFor();
}

/** True if the page has the global (debug hook) defined. */
export function hasGlobal(p: Phone, name: string): Promise<boolean> {
  return p.page.evaluate((n) => (window as unknown as Record<string, unknown>)[n] !== undefined, name);
}