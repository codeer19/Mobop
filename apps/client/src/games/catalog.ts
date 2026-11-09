import { GAME_IDS, type GameId } from '@mobop/protocol';
import type { GameDefinition } from './types.js';

/** What a game card shows: playable cards have a PLAY button, coming-soon cards a SOON tag instead. */
export interface CardModel {
  id: string;
  name: string;
  description: string;
  cardArt: string | null;
  /** "2–4 PHONES" */
  players: string;
  playable: boolean;
  playLabel: string;
  playTestId: string;
  cardTestId: string;
}

export function isGameId(id: string): id is GameId {
  return (GAME_IDS as readonly string[]).includes(id);
}

/** A card can be played only when it is available, has screens and its id is a protocol game id. */
export function isPlayable(def: GameDefinition): boolean {
  return def.status === 'available' && def.screens !== undefined && isGameId(def.id);
}

export function playersLabel(def: Pick<GameDefinition, 'minPlayers' | 'maxPlayers'>): string {
  return def.minPlayers === def.maxPlayers ? `${def.minPlayers} PHONES` : `${def.minPlayers}–${def.maxPlayers} PHONES`;
}

export function cardModel(def: GameDefinition): CardModel {
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    cardArt: def.cardArt,
    players: playersLabel(def),
    playable: isPlayable(def),
    playLabel: def.playLabel,
    playTestId: def.playTestId ?? `btn-play-${def.id}`,
    cardTestId: `game-card-${def.id}`,
  };
}

/**
 * The definition for a room's game. Unknown or non-playable ids fall back to the first playable game
 * (an old server sends no gameId: its rooms are Slime Volley).
 */
export function gameFor(games: readonly GameDefinition[], id: string | null | undefined): GameDefinition {
  const hit = games.find((g) => g.id === id && isPlayable(g));
  const fallback = games.find(isPlayable);
  const def = hit ?? fallback;
  if (!def) throw new Error('game registry has no playable game');
  return def;
}

/** Registry sanity: unique ids and test ids, player ranges within 2..4 (1 for solo practice is not a card). */
export function validateRegistry(games: readonly GameDefinition[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const tids = new Set<string>();
  for (const g of games) {
    if (ids.has(g.id)) problems.push(`duplicate id ${g.id}`);
    ids.add(g.id);
    const tid = cardModel(g).playTestId;
    if (tids.has(tid)) problems.push(`duplicate play test id ${tid}`);
    tids.add(tid);
    if (g.minPlayers < 2 || g.maxPlayers > 4 || g.minPlayers > g.maxPlayers) problems.push(`${g.id}: players ${g.minPlayers}..${g.maxPlayers}`);
    if (g.status === 'available' && !g.screens) problems.push(`${g.id}: available without screens`);
  }
  return problems;
}
