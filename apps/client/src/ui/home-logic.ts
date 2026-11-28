import { DEFAULT_GAME_ID, type GameId, type RoomState } from '@mobop/protocol';
import { gameFor, isGameId } from '../games/catalog.js';
import type { GameDefinition, GameScreens } from '../games/types.js';
import type { NetClient, RoomSession } from '../net/contract.js';

/** Which screen the online app shows. */
export type Route =
  | { kind: 'home' }
  | { kind: 'room'; game: GameDefinition; screen: keyof Omit<GameScreens, 'Practice'>; phase: RoomState['phase'] };

/**
 * Home unless this phone sits in a room; then the room's game (room.gameId, fixed at creation) picks the
 * lobby / arrange / play screens. Joining by code or link therefore always lands in the right game.
 */
export function routeFor(games: readonly GameDefinition[], hasNet: boolean, session: RoomSession | null, room: RoomState | null): Route {
  if (!hasNet || !session || !room) return { kind: 'home' };
  const game = gameFor(games, room.gameId);
  const screen = room.phase === 'lobby' ? 'Lobby' : room.phase === 'arranging' ? 'Arrange' : 'Play';
  return { kind: 'room', game, screen, phase: room.phase };
}

/** The play sheet: for one game (create + join) or join-only (`null`: join link, QR button). */
export interface PlayTarget {
  gameId: string | null;
}

/** The game a CREATE ROOM from this play sheet creates. */
export function createGameId(target: PlayTarget): GameId {
  return target.gameId !== null && isGameId(target.gameId) ? target.gameId : DEFAULT_GAME_ID;
}

/** CREATE ROOM / JOIN ROOM against the net client: create uses the play sheet's game, join the room's game. */
export async function roomAction(net: Pick<NetClient, 'createRoom' | 'joinRoom'>, action: 'create' | 'join', who: string, code: string, target: PlayTarget): Promise<RoomSession> {
  return action === 'create' ? net.createRoom(who, createGameId(target)) : net.joinRoom(code, who);
}

/** What to do after a room QR was scanned. */
export type ScanPlan =
  /** Join `code`; first switch to `switchTo` (already checked) unless it is null. */
  | { kind: 'join'; code: string; switchTo: string | null }
  /** The QR names a server that does not answer. `fallback`: another server is configured to try with the code. */
  | { kind: 'unreachable'; code: string; url: string; fallback: boolean }
  /** No server in the QR and none configured: ask for one. */
  | { kind: 'no_server'; code: string };

/**
 * A scanned QR that names a different game server is checked (`GET /health`) before the app switches to
 * it, as the Settings field does; a QR without a server joins on the current one.
 */
export async function planScannedJoin(qr: { code: string; serverUrl: string | null }, current: string | null, check: (url: string) => Promise<boolean>): Promise<ScanPlan> {
  const { code, serverUrl } = qr;
  if (serverUrl === null || serverUrl === current) return current === null ? { kind: 'no_server', code } : { kind: 'join', code, switchTo: null };
  if (await check(serverUrl)) return { kind: 'join', code, switchTo: serverUrl };
  return { kind: 'unreachable', code, url: serverUrl, fallback: current !== null };
}

/** Sheet title for the play sheet. */
export function playSheetTitle(games: readonly GameDefinition[], target: PlayTarget): string {
  const def = target.gameId !== null ? games.find((g) => g.id === target.gameId) : undefined;
  return def ? `Play ${def.name}` : 'Join a room';
}
