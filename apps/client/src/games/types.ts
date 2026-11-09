import type { ComponentType } from 'react';
import type { GamePaused, RoomState } from '@mobop/protocol';
import type { NetClient } from '../net/contract.js';

/**
 * One game in the arcade. Adding a game = one entry in `registry.ts` (its screens live in their own
 * module). A `coming-soon` entry has no screens: its card shows no PLAY button.
 */
export type GameStatus = 'available' | 'coming-soon';

/** Lobby (room phase `lobby`). */
export interface GameLobbyProps {
  room: RoomState;
  meId: string | null;
  online: boolean;
  /** Back to Arcade: leaves the room. */
  onLeave: () => void;
  onShare: () => void;
  onReady: (ready: boolean) => void;
  onStart: () => void;
}

/** Arrange (room phase `arranging`). */
export interface GameArrangeProps {
  room: RoomState;
  meId: string | null;
  online: boolean;
  onPlaced: () => void;
  /** Back to Lobby for the whole room. */
  onBack: () => void;
}

/**
 * The match and its results (room phases `playing` and `results`). One component for both, so a game
 * can keep its canvas up for the last moment of a match (Ghost Chase plays the crash before game over).
 */
export interface GamePlayProps {
  net: NetClient;
  room: RoomState;
  meId: string | null;
  myName: string;
  paused: GamePaused | null;
  online: boolean;
  onRematch: () => void;
  /** Back to Lobby for the whole room. */
  onLobby: () => void;
  /** Back to Arcade: leaves the room. */
  onArcade: () => void;
}

/** Solo practice on one phone (`?practice=…`). */
export interface GamePracticeProps {
  pxPerMm: number;
  /** The page's query string (game-specific options). */
  params: URLSearchParams;
  onExit: () => void;
}

export interface GameScreens {
  Lobby: ComponentType<GameLobbyProps>;
  Arrange: ComponentType<GameArrangeProps>;
  Play: ComponentType<GamePlayProps>;
  Practice?: ComponentType<GamePracticeProps>;
}

export interface GameDefinition {
  /** A protocol GameId for playable games; any unique string for coming-soon cards. */
  id: string;
  name: string;
  /** Card copy (one sentence). */
  description: string;
  /** Card art (326 x 128 at 1x) and game icon URLs from the asset manifests, or null (coming soon). */
  cardArt: string | null;
  icon: string | null;
  minPlayers: number;
  maxPlayers: number;
  status: GameStatus;
  /** Label of the card's play button. */
  playLabel: string;
  /** How-to-play lines (one screen, product pillar 2). */
  howTo: readonly string[];
  /** Title of the share sheet for a room link. */
  shareTitle: string;
  /**
   * data-testid of the card's play button. Default `btn-play-<id>`. Slime Volley keeps `btn-play`
   * (the existing e2e suite clicks it as "the" PLAY button).
   */
  playTestId?: string;
  /** Screens, absent for coming-soon entries. */
  screens?: GameScreens;
}
