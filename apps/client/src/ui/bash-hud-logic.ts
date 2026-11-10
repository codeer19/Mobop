import { COUNTDOWN_TICKS, LIVES, TICK_HZ, type BashEvent, type CarColour } from '@mobop/bash-sim';
import { carColourForSlot } from '@mobop/protocol';
import { colourName, countdownShown, type CountdownShown } from '../game/bash-view.js';
import type { BashFrame, RenderCar } from '../net/contract.js';
import { formatClock } from './lobby-logic.js';

/** Player names by id (room roster, or the practice names). */
export type NameOf = (playerId: string) => string;

export interface HudTag {
  playerId: string;
  colour: CarColour;
  name: string;
  /** Lives left and the lives at the start (hearts: left in colour, the rest grey). */
  lives: number;
  maxLives: number;
  out: boolean;
  you: boolean;
}

export interface BashHudState {
  tags: HudTag[];
  /** "1:30", or null in overtime (the OVERTIME pill shows instead) and before the first frame. */
  timer: string | null;
  overtime: boolean;
  /** Colours of the cars still in, in seat order ("N LEFT" + one dot each). */
  left: CarColour[];
  countdown: CountdownShown;
}

/**
 * Compact HUD in the 390 px frame. The approved mocks put row 2 at y 99–133, over the top rim lip that starts
 * at y 109 (25 mm line − 30 px rim): here row 1 tags are y 47–84 and row 2 y 86–109, so nothing covers the rim
 * lights, the kerb or the floor.
 */
export const HUD_LAYOUT = { tagTop: 47, tagH: 34, row2Top: 86, rowH: 21 } as const;

/** Tag width per player count (README: 88 px for 4, 112 for 3, 132 for 2). */
export function tagWidth(n: number): number {
  return n >= 4 ? 88 : n === 3 ? 112 : 132;
}

export const EMPTY_BASH_HUD: BashHudState = { tags: [], timer: null, overtime: false, left: [], countdown: null };

/** Hearts per car: the default lives, or more when the server was started with BASH_LIVES. */
export function maxLivesOf(cars: readonly Pick<RenderCar, 'lives'>[]): number {
  return Math.max(LIVES, ...cars.map((c) => c.lives));
}

/** Timer text from the clock: "M:SS", rounded up (0:00 only at the end). */
export function bashTimerText(clockTicks: number): string {
  return formatClock(clockTicks);
}

/** HUD values from the frame the scene drew last (polled at <= 10 Hz). */
export function bashHudState(frame: BashFrame | null, nameOf: NameOf, localId: string | null, maxLives?: number): BashHudState {
  if (!frame) return EMPTY_BASH_HUD;
  const max = maxLives ?? maxLivesOf(frame.cars);
  const tags = frame.cars.map((c) => ({ playerId: c.playerId, colour: c.colour, name: nameOf(c.playerId), lives: Math.max(0, c.lives), maxLives: max, out: c.state === 'out', you: c.playerId === localId }));
  const overtime = frame.phase === 'overtime';
  return {
    tags,
    timer: overtime ? null : bashTimerText(frame.clockTicks),
    overtime,
    left: frame.cars.filter((c) => c.state !== 'out').map((c) => c.colour),
    countdown: countdownShown(frame),
  };
}

export function sameBashHud(a: BashHudState, b: BashHudState): boolean {
  if (a.timer !== b.timer || a.overtime !== b.overtime || a.countdown !== b.countdown || a.left.join() !== b.left.join() || a.tags.length !== b.tags.length) return false;
  return a.tags.every((t, i) => {
    const u = b.tags[i]!;
    return t.playerId === u.playerId && t.lives === u.lives && t.maxLives === u.maxLives && t.out === u.out && t.name === u.name && t.you === u.you && t.colour === u.colour;
  });
}

/** "3 LEFT" */
export function leftText(n: number): string {
  return `${n} LEFT`;
}

/** Heart states for a tag: true = life left (colour), false = lost (grey). */
export function hearts(lives: number, maxLives: number): boolean[] {
  return Array.from({ length: Math.max(0, maxLives) }, (_, i) => i < lives);
}

// ---------------------------------------------------------------- banners

export interface BashBanner {
  kind: 'out' | 'ko';
  colour: CarColour;
  text: string;
  /** performance.now() ms after which it is gone. */
  until: number;
}

export const OUT_BANNER_MS = 2200;
export const KO_NOTE_MS = 1300;

/** The elimination banner ("RED IS OUT!") for an 'out' event; a smaller "RED KO!" note for a 'ko' with lives left. */
export function bannerFor(e: BashEvent, colourOf: (playerId: string) => CarColour | null, nowMs: number): BashBanner | null {
  if (e.type === 'out') {
    const c = colourOf(e.playerId);
    return c ? { kind: 'out', colour: c, text: `${colourName(c)} IS OUT!`, until: nowMs + OUT_BANNER_MS } : null;
  }
  if (e.type === 'ko' && e.livesLeft > 0) {
    const c = colourOf(e.playerId);
    return c ? { kind: 'ko', colour: c, text: `${colourName(c)} KO!`, until: nowMs + KO_NOTE_MS } : null;
  }
  return null;
}

// ---------------------------------------------------------------- lobby

export interface DriverRow {
  id: string;
  name: string;
  colour: CarColour;
  ready: boolean;
  connected: boolean;
  host: boolean;
  you: boolean;
}

/** Lobby drivers in seat order; the car colour depends only on the seat (carColourForSlot). */
export function driverRows(players: readonly { id: string; name: string; slot: number; ready: boolean; connected: boolean }[], hostId: string, meId: string | null): DriverRow[] {
  return [...players]
    .sort((a, b) => a.slot - b.slot)
    .map((p) => ({ id: p.id, name: p.name, colour: carColourForSlot(p.slot), ready: p.ready, connected: p.connected, host: p.id === hostId, you: p.id === meId }));
}

// ---------------------------------------------------------------- results

export interface ResultRow {
  rank: number;
  playerId: string;
  colour: CarColour;
  name: string;
  kos: number;
  lives: number;
  maxLives: number;
  you: boolean;
}

export interface BashResults {
  /** "RED WINS!" or "DRAW!" */
  headline: string;
  /** Winner's colour (banner tone), null for a draw. */
  colour: CarColour | null;
  subtitle: string;
  rows: ResultRow[];
  /** "1:12" (battle + overtime; the countdown is not counted). */
  matchTime: string;
}

/** Battle time of the match from the final frame's tick. */
export function matchTimeText(tick: number): string {
  const s = Math.max(0, Math.floor((tick - COUNTDOWN_TICKS) / TICK_HZ));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Results from the newest authoritative frame (latest(), the same on every phone): the winner, the ranking
 * (server order; when it is missing, most lives then most KOs), KOs and lives per car, and the match time.
 */
export function bashResults(latest: BashFrame | null, nameOf: NameOf, localId: string | null): BashResults {
  const cars = latest?.cars ?? [];
  const max = maxLivesOf(cars);
  const byId = new Map(cars.map((c) => [c.playerId, c]));
  const order = latest && latest.ranking.length > 0 ? latest.ranking.filter((id) => byId.has(id)) : [];
  for (const c of [...cars].sort((a, b) => b.lives - a.lives || b.kos - a.kos || a.slot - b.slot)) if (!order.includes(c.playerId)) order.push(c.playerId);
  const rows = order.map((id, i) => {
    const c = byId.get(id)!;
    return { rank: i + 1, playerId: id, colour: c.colour, name: nameOf(id), kos: c.kos, lives: Math.max(0, c.lives), maxLives: max, you: id === localId };
  });
  const winner = latest?.winner ? byId.get(latest.winner) ?? null : null;
  let subtitle = 'Nobody is left standing alone.';
  if (winner) {
    const standing = cars.filter((c) => c.state !== 'out').length;
    subtitle = standing <= 1 ? `${nameOf(winner.playerId)} is the last car on the floor` : `${nameOf(winner.playerId)} has the most lives left`;
  }
  return {
    headline: winner ? `${colourName(winner.colour)} WINS!` : 'DRAW!',
    colour: winner?.colour ?? null,
    subtitle,
    rows,
    matchTime: matchTimeText(latest?.tick ?? 0),
  };
}

/** "2 of 4 want to play again"; null when nobody else votes (solo). */
export function bashPlayAgainText(votes: number, voters: number): string | null {
  return voters > 1 ? `${votes} of ${voters} want to play again` : null;
}
