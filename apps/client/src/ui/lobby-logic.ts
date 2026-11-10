import type { RoomPlayer, RoomState } from '@mobop/protocol';
import type { Team } from '@mobop/sim';

export const MAX_SEATS = 4;

export type StartBlock = 'not_enough_players' | 'player_disconnected' | 'not_all_ready' | 'team_empty' | 'missing_device' | null;

/**
 * Whether the room's game has teams: only Slime Volley (an old server sends no gameId: Slime Volley).
 * Ghost Chase phones play together, Bumper Bash is a free-for-all.
 */
export function hasTeams(room: Pick<RoomState, 'gameId'> | { gameId?: string }): boolean {
  return room.gameId === undefined || room.gameId === 'slime-volley';
}

/** Mirrors the server's game:start checks so the button state matches what the server accepts. */
export function startBlock(room: RoomState): StartBlock {
  const ps = room.players;
  if (ps.length < 2) return 'not_enough_players';
  if (ps.some((p) => !p.connected)) return 'player_disconnected';
  if (ps.some((p) => !p.ready)) return 'not_all_ready';
  if (hasTeams(room) && (!ps.some((p) => p.team === 0) || !ps.some((p) => p.team === 1))) return 'team_empty';
  if (ps.some((p) => !p.device)) return 'missing_device';
  return null;
}

/** Hint under the lobby button. */
export function lobbyHint(room: RoomState, meId: string | null): string {
  const block = startBlock(room);
  const me = room.players.find((p) => p.id === meId);
  const host = room.players.find((p) => p.id === room.hostId);
  switch (block) {
    case 'not_enough_players':
      return 'Waiting for a friend to join…';
    case 'player_disconnected': {
      const away = room.players.find((p) => !p.connected);
      return `Waiting for ${away?.name ?? 'a player'} to reconnect…`;
    }
    case 'not_all_ready': {
      const waiting = room.players.filter((p) => !p.ready);
      if (waiting.length === 1 && waiting[0]!.id === meId) return 'Tap READY when you are set!';
      const others = waiting.filter((p) => p.id !== meId);
      const first = others[0] ?? waiting[0]!;
      return others.length > 1 ? `Waiting for ${others.length} players to get ready…` : `Waiting for ${first.name} to get ready…`;
    }
    case 'team_empty':
      return 'Teams are picked automatically. Waiting for the server…';
    case 'missing_device':
      return 'Measuring screens…';
    default:
      return me && me.id === room.hostId ? 'Everyone is ready!' : `Waiting for ${host?.name ?? 'the host'} to start…`;
  }
}

export function readyCount(room: RoomState): number {
  return room.players.filter((p) => p.ready).length;
}

/** Players sorted for the lobby list (left-to-right slot order). */
export function playersInSlotOrder(room: RoomState): RoomPlayer[] {
  return [...room.players].sort((a, b) => a.slot - b.slot);
}

/** Match format from the (automatic) teams: "1V1", "1V2", "2V2"; null with fewer than 2 players or an empty team. */
export function matchFormat(players: readonly Pick<RoomPlayer, 'team'>[]): string | null {
  const coral = players.filter((p) => p.team === 0).length;
  const cyan = players.length - coral;
  if (coral === 0 || cyan === 0) return null;
  return `${coral}V${cyan}`;
}

export interface DiagramPhone {
  id: string;
  slot: number;
  team: Team;
  you: boolean;
}

export interface CourtDiagram {
  /** Phones left to right (slot order). */
  phones: DiagramPhone[];
  /** The net sits after this many phones (the number of coral phones); null when a team is empty. */
  netAfter: number | null;
}

/** The phone row as it will lie on the table: left to right by slot, team colours, the net, YOU. */
export function courtDiagram(room: Pick<RoomState, 'players'>, meId: string | null): CourtDiagram {
  const phones = [...room.players]
    .sort((a, b) => a.slot - b.slot)
    .map((p) => ({ id: p.id, slot: p.slot, team: p.team, you: p.id === meId }));
  const coral = phones.filter((p) => p.team === 0).length;
  return { phones, netAfter: coral > 0 && coral < phones.length ? coral : null };
}

/** Slime avatar per player id from the room roster (the server assigns them in join order). */
export function avatarMap(players: readonly Pick<RoomPlayer, 'id' | 'avatar'>[]): Record<string, RoomPlayer['avatar']> {
  const out: Record<string, RoomPlayer['avatar']> = {};
  for (const p of players) out[p.id] = p.avatar;
  return out;
}

export function otherTeam(t: Team): Team {
  return t === 0 ? 1 : 0;
}

export function teamName(t: Team): 'Coral' | 'Cyan' {
  return t === 0 ? 'Coral' : 'Cyan';
}

/** Lobby toasts: who joined and who left between two room states. */
export function rosterChanges(prev: RoomState | null, next: RoomState): { joined: RoomPlayer[]; left: RoomPlayer[] } {
  if (!prev || prev.code !== next.code) return { joined: [], left: [] };
  const before = new Map(prev.players.map((p) => [p.id, p]));
  const after = new Map(next.players.map((p) => [p.id, p]));
  return {
    joined: next.players.filter((p) => !before.has(p.id)),
    left: prev.players.filter((p) => !after.has(p.id)),
  };
}

export type Outcome = 'win' | 'lose';

export interface FinalResult {
  winner: Team | null;
  score: [number, number];
}

/**
 * Score and winner for the results screen (QA-2). The newest authoritative frame (`latest()`, no
 * interpolation delay) wins when it already reports a winner; otherwise the matchEnd event result;
 * otherwise whatever the latest frame says.
 */
export function finalResult(
  latest: { winner: Team | null; score: readonly [number, number] } | null,
  fromEvent: FinalResult | null,
): FinalResult {
  if (latest && latest.winner !== null) return { winner: latest.winner, score: [latest.score[0], latest.score[1]] };
  if (fromEvent) return fromEvent;
  return { winner: latest?.winner ?? null, score: latest ? [latest.score[0], latest.score[1]] : [0, 0] };
}

/** Win/lose from the final winner and the local player's team (null winner: compare the score). */
export function outcomeFor(winner: Team | null, score: readonly [number, number], myTeam: Team): Outcome {
  const w: Team | null = winner ?? (score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1);
  return w === myTeam ? 'win' : 'lose';
}

/** "1:42" from sim clock ticks (60 Hz), rounded up so 0:00 shows only at the end. */
export function formatClock(clockTicks: number): string {
  const s = Math.max(0, Math.ceil(clockTicks / 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** In-game name pill: "YOU" when no real name is set (empty or the "You" placeholder), else "Name · YOU". */
export function namePillText(name: string): string {
  const n = name.trim();
  return n === '' || n.toLowerCase() === 'you' ? 'YOU' : `${n} · YOU`;
}

/** Toasts drawn at once (newest last). */
export const MAX_VISIBLE_TOASTS = 2;

export function visibleToasts<T>(items: readonly T[]): T[] {
  return items.slice(-MAX_VISIBLE_TOASTS);
}

/** Errors go to the top stack, everything else to the bottom stack; each keeps its newest 2. */
export function splitToasts<T extends { error?: boolean | undefined }>(items: readonly T[]): { top: T[]; bottom: T[] } {
  return { top: visibleToasts(items.filter((t) => t.error)), bottom: visibleToasts(items.filter((t) => !t.error)) };
}

/**
 * Adds a toast to the queue (QA-15). If a queued toast already has the same text, no new toast is
 * added: that toast moves to the newest position (so it is drawn) and keeps its id, so the caller
 * restarts its timer instead of starting a second one. `refreshedId` is that id, or null if `item`
 * was appended. The queue keeps its newest `max` items.
 */
export function pushToast<T extends { id: number; text: string }>(
  list: readonly T[],
  item: T,
  max: number,
): { list: T[]; refreshedId: number | null } {
  const same = list.find((x) => x.text === item.text);
  if (same) return { list: [...list.filter((x) => x !== same), same], refreshedId: same.id };
  return { list: [...list, item].slice(-max), refreshedId: null };
}

/** Which screen the app shows, used to clear stale roster toasts on a screen change. */
export type ScreenKey = 'menu' | RoomState['phase'];

/**
 * "X joined / left" toasts only during the match and on results. The lobby list and the arrange
 * screen already show who is in the room, and the toast would cover those rows.
 */
export function rosterToastsAllowed(screen: ScreenKey): boolean {
  return screen === 'playing' || screen === 'results';
}

/** Absolute deadline (performance.now() ms) for a `game:paused` message received at `nowMs`. */
export function pauseDeadline(secondsLeft: number, nowMs: number): number {
  return nowMs + Math.max(0, secondsLeft) * 1000;
}

/** Whole seconds shown in "Seat held for N s", rounded up, never negative. */
export function secondsUntil(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}
