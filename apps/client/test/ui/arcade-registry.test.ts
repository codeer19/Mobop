import { describe, expect, it, vi } from 'vitest';
import type { RoomPlayer, RoomState } from '@mobop/protocol';
import { cardModel, gameFor, isPlayable, playersLabel, validateRegistry } from '../../src/games/catalog.js';
import { GAMES } from '../../src/games/registry.js';
import type { GameDefinition, GameScreens } from '../../src/games/types.js';
import { createGameId, playSheetTitle, roomAction, routeFor } from '../../src/ui/home-logic.js';
import { homeContentHeight } from '../../src/ui/screens/HomeScreen.js';
import { hasTeams, lobbyHint, startBlock } from '../../src/ui/lobby-logic.js';
import { parsePractice } from '../../src/ui/deep-link.js';
import type { NetClient, RoomSession } from '../../src/net/contract.js';

function player(id: string, o: Partial<RoomPlayer> = {}): RoomPlayer {
  return { id, name: id.toUpperCase(), team: 0, ready: true, connected: true, placed: false, slot: 0, avatar: 'pip', device: { widthMm: 70, heightMm: 150, pxPerMm: 5.6 }, ...o };
}
function room(gameId: RoomState['gameId'], phase: RoomState['phase'], players: RoomPlayer[] = [player('a')]): RoomState {
  return { code: 'KZPW', phase, hostId: players[0]?.id ?? 'a', players, rematchVotes: [], gameId };
}
const session: RoomSession = { code: 'KZPW', playerId: 'a', seatToken: 't' };

describe('game registry', () => {
  it('has Slime Volley, Ghost Chase and Bumper Bash (third, available) and the coming-soon placeholder last', () => {
    expect(GAMES.map((g) => g.id)).toEqual(['slime-volley', 'ghost-chase', 'bumper-bash', 'coming-soon']);
    expect(GAMES.map(isPlayable)).toEqual([true, true, true, false]);
    expect(cardModel(GAMES[3]!)).toMatchObject({ playable: false, cardTestId: 'game-card-coming-soon' });
    expect(GAMES[2]!.description).toBe("Crash into your friends. Don't get knocked out.");
    expect(cardModel(GAMES[2]!)).toMatchObject({ playTestId: 'btn-play-bumper-bash', cardTestId: 'game-card-bumper-bash', players: '2–4 PHONES', playable: true });
    expect(GAMES[2]!.cardArt).toBeTruthy();
    expect(GAMES[2]!.icon).toBeTruthy();
    expect(gameFor(GAMES, 'coming-soon').id).toBe('slime-volley');
    expect(GAMES[0]!.description).toBe('Swipe, bounce and smash your way to victory.');
    expect(GAMES[1]!.description).toBe('Run, jump, slide and survive across every screen.');
    expect(validateRegistry(GAMES)).toEqual([]);
  });

  it('card test ids: Slime Volley keeps btn-play (e2e), others are btn-play-<id>', () => {
    const [sv, gc] = GAMES.map(cardModel);
    expect(sv).toMatchObject({ playTestId: 'btn-play', cardTestId: 'game-card-slime-volley', players: '2–4 PHONES', playable: true, playLabel: 'PLAY' });
    expect(gc).toMatchObject({ playTestId: 'btn-play-ghost-chase', cardTestId: 'game-card-ghost-chase', playable: true });
    expect(sv!.cardArt).toBeTruthy();
    expect(gc!.cardArt).toBeTruthy();
  });

  it('a coming-soon entry is listed but not playable, and is never routed to', () => {
    const soon: GameDefinition = { id: 'mystery', name: 'Coming soon', description: 'A brand-new game for your table.', cardArt: null, icon: null, minPlayers: 2, maxPlayers: 4, status: 'coming-soon', playLabel: 'PLAY', howTo: [], shareTitle: '' };
    const test = [...GAMES, soon];
    expect(validateRegistry(test)).toEqual([]);
    expect(cardModel(soon)).toMatchObject({ playable: false, cardTestId: 'game-card-mystery' });
    expect(isPlayable(soon)).toBe(false);
    // a room id that is not playable falls back to the first playable game
    expect(gameFor(test, 'mystery').id).toBe('slime-volley');
    // "available" with screens but an id the protocol does not know is not playable either
    expect(isPlayable({ ...soon, status: 'available', screens: GAMES[0]!.screens as GameScreens })).toBe(false);
  });

  it('flags broken registries', () => {
    expect(validateRegistry([GAMES[0]!, GAMES[0]!])).toContain('duplicate id slime-volley');
    expect(validateRegistry([{ ...GAMES[1]!, minPlayers: 1 }])).toHaveLength(1);
    expect(validateRegistry([{ ...GAMES[1]!, screens: undefined } as GameDefinition])).toEqual(['ghost-chase: available without screens']);
    expect(playersLabel({ minPlayers: 2, maxPlayers: 2 })).toBe('2 PHONES');
  });

  it('home list scrolls only when the cards do not fit', () => {
    expect(homeContentHeight(2)).toBe(844);
    expect(homeContentHeight(3)).toBeGreaterThan(844);
  });
});

describe('routing by room.gameId', () => {
  it('home without a room, or without a server', () => {
    expect(routeFor(GAMES, true, null, null)).toEqual({ kind: 'home' });
    expect(routeFor(GAMES, false, session, room('ghost-chase', 'lobby'))).toEqual({ kind: 'home' });
  });

  it('each phase of each game picks that game screens', () => {
    for (const id of ['slime-volley', 'ghost-chase', 'bumper-bash'] as const) {
      const def = GAMES.find((g) => g.id === id)!;
      const s = def.screens!;
      const at = (phase: RoomState['phase']) => routeFor(GAMES, true, session, room(id, phase));
      expect(at('lobby')).toMatchObject({ kind: 'room', screen: 'Lobby', game: { id } });
      expect(at('arranging')).toMatchObject({ screen: 'Arrange' });
      expect(at('playing')).toMatchObject({ screen: 'Play' });
      expect(at('results')).toMatchObject({ screen: 'Play' });
      const r = at('lobby');
      if (r.kind === 'room') expect(r.game.screens!.Lobby).toBe(s.Lobby);
    }
    // the two games really have different lobby and arrange screens
    expect(GAMES[0]!.screens!.Lobby).not.toBe(GAMES[1]!.screens!.Lobby);
    expect(GAMES[0]!.screens!.Arrange).not.toBe(GAMES[1]!.screens!.Arrange);
    expect(new Set(GAMES.slice(0, 3).map((g) => g.screens!.Lobby)).size).toBe(3);
    expect(new Set(GAMES.slice(0, 3).map((g) => g.screens!.Play)).size).toBe(3);
  });

  it('home -> Bumper Bash PLAY -> play sheet -> CREATE ROOM -> the bash lobby; join by code lands there too', async () => {
    expect(playSheetTitle(GAMES, { gameId: 'bumper-bash' })).toBe('Play Bumper Bash');
    const net = { createRoom: vi.fn(async () => session), joinRoom: vi.fn(async () => session) };
    await roomAction(net, 'create', 'Mia', '', { gameId: 'bumper-bash' });
    expect(net.createRoom).toHaveBeenLastCalledWith('Mia', 'bumper-bash');
    await roomAction(net, 'join', 'Leo', 'KZPW', { gameId: null });
    expect(net.joinRoom).toHaveBeenLastCalledWith('KZPW', 'Leo');
    const bash = GAMES.find((g) => g.id === 'bumper-bash')!;
    const r = routeFor(GAMES, true, session, room('bumper-bash', 'lobby'));
    expect(r.kind === 'room' && r.game.id).toBe('bumper-bash');
    if (r.kind === 'room') expect(r.game.screens!.Lobby).toBe(bash.screens!.Lobby);
    expect(bash.screens!.Practice).toBeDefined();
  });

  it('joining a chase room by code lands in the chase lobby (the room decides, not the sheet)', async () => {
    const net = { createRoom: vi.fn(async () => session), joinRoom: vi.fn(async () => session) } satisfies Pick<NetClient, 'createRoom' | 'joinRoom'>;
    // the play sheet was opened from the Slime Volley card, the room is Ghost Chase
    await roomAction(net, 'join', 'Mia', 'KZPW', { gameId: 'slime-volley' });
    expect(net.joinRoom).toHaveBeenCalledWith('KZPW', 'Mia');
    const r = routeFor(GAMES, true, session, room('ghost-chase', 'lobby'));
    expect(r.kind === 'room' && r.game.id).toBe('ghost-chase');
  });

  it('home -> card PLAY -> CREATE ROOM creates a room for that card game', async () => {
    const net = { createRoom: vi.fn(async () => session), joinRoom: vi.fn(async () => session) };
    await roomAction(net, 'create', 'Mia', '', { gameId: 'ghost-chase' });
    expect(net.createRoom).toHaveBeenLastCalledWith('Mia', 'ghost-chase');
    await roomAction(net, 'create', 'Mia', '', { gameId: 'slime-volley' });
    expect(net.createRoom).toHaveBeenLastCalledWith('Mia', 'slime-volley');
    // join-only sheet (deep link) never creates anything but would default to Slime Volley
    expect(createGameId({ gameId: null })).toBe('slime-volley');
    expect(createGameId({ gameId: 'mystery' })).toBe('slime-volley');
  });

  it('play sheet titles', () => {
    expect(playSheetTitle(GAMES, { gameId: 'slime-volley' })).toBe('Play Slime Volley');
    expect(playSheetTitle(GAMES, { gameId: 'ghost-chase' })).toBe('Play Ghost Chase');
    expect(playSheetTitle(GAMES, { gameId: null })).toBe('Join a room');
  });

  it('an old room without gameId is Slime Volley', () => {
    const r = routeFor(GAMES, true, session, { ...room('slime-volley', 'lobby'), gameId: undefined as unknown as RoomState['gameId'] });
    expect(r.kind === 'room' && r.game.id).toBe('slime-volley');
  });
});

describe('lobby rules per game', () => {
  it('Ghost Chase has no team rule (every chase seat is team 0)', () => {
    const ps = [player('a'), player('b', { slot: 1 })];
    expect(hasTeams(room('ghost-chase', 'lobby'))).toBe(false);
    expect(startBlock(room('ghost-chase', 'lobby', ps))).toBeNull();
    expect(startBlock(room('slime-volley', 'lobby', ps))).toBe('team_empty');
    expect(lobbyHint(room('ghost-chase', 'lobby', ps), 'a')).toBe('Everyone is ready!');
  });

  it('practice links', () => {
    expect(parsePractice('https://x.test/?practice=chase')).toEqual({ practice: true, game: 'ghost-chase' });
    expect(parsePractice('https://x.test/?practice=1')).toEqual({ practice: true });
  });
});
