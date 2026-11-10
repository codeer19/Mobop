import type { z } from 'zod';
import {
  clockPingSchema,
  gameLobbySchema,
  gamePlacedSchema,
  gameRematchSchema,
  gameStartSchema,
  inputFlickSchema,
  inputDriveSchema,
  inputJumpSchema,
  inputSlideSchema,
  inputTapSchema,
  playerDeviceSchema,
  playerReadySchema,
  playerTeamSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomLeaveSchema,
  type ClockPingAck,
  type RoomCreateAck,
  type RoomJoinAck,
} from './client-messages.js';
import {
  errorMessageSchema,
  gameEventsSchema,
  gameLayoutSchema,
  gamePausedSchema,
  gameSnapSchema,
  roomStateSchema,
  type ErrorMessage,
  type GameEvents,
  type GameLayout,
  type GamePaused,
  type GameSnap,
  type RoomState,
} from './server-messages.js';
import {
  chaseEventsSchema,
  chaseLayoutSchema,
  chaseSnapSchema,
  type ChaseEvents,
  type ChaseLayout,
  type ChaseSnap,
} from './chase-messages.js';
import {
  bashEventsSchema,
  bashLayoutSchema,
  bashSnapSchema,
  type BashEvents,
  type BashLayout,
  type BashSnap,
} from './bash-messages.js';

/** Validation schema for each client → server event (the server parses every payload with these). */
export const clientEventSchemas = {
  'room:create': roomCreateSchema,
  'room:join': roomJoinSchema,
  'room:leave': roomLeaveSchema,
  'player:device': playerDeviceSchema,
  'player:ready': playerReadySchema,
  'player:team': playerTeamSchema,
  'game:start': gameStartSchema,
  'game:placed': gamePlacedSchema,
  'input:flick': inputFlickSchema,
  'input:tap': inputTapSchema,
  'input:jump': inputJumpSchema,
  'input:slide': inputSlideSchema,
  'input:drive': inputDriveSchema,
  'game:rematch': gameRematchSchema,
  'game:lobby': gameLobbySchema,
  'clock:ping': clockPingSchema,
} as const;

/** Validation schema for each server → client event (the client parses every payload with these). */
export const serverEventSchemas = {
  'room:state': roomStateSchema,
  'game:layout': gameLayoutSchema,
  'game:snap': gameSnapSchema,
  'game:events': gameEventsSchema,
  'game:paused': gamePausedSchema,
  'chase:layout': chaseLayoutSchema,
  'chase:snap': chaseSnapSchema,
  'chase:events': chaseEventsSchema,
  'bash:layout': bashLayoutSchema,
  'bash:snap': bashSnapSchema,
  'bash:events': bashEventsSchema,
  error: errorMessageSchema,
} as const;

type In<S extends z.ZodType> = z.input<S>;
export type Ack<T> = (response: T) => void;

/**
 * Socket.IO event map, client → server. Use as `Socket<ServerToClientEvents, ClientToServerEvents>`
 * on the client and `Server<ClientToServerEvents, ServerToClientEvents>` on the server.
 * Payload types are what a well-behaved client sends; the server still treats them as `unknown`.
 */
export interface ClientToServerEvents {
  'room:create': (payload: In<typeof roomCreateSchema>, ack: Ack<RoomCreateAck>) => void;
  'room:join': (payload: In<typeof roomJoinSchema>, ack: Ack<RoomJoinAck>) => void;
  'room:leave': (payload?: In<typeof roomLeaveSchema>) => void;
  'player:device': (payload: In<typeof playerDeviceSchema>) => void;
  'player:ready': (payload: In<typeof playerReadySchema>) => void;
  'player:team': (payload: In<typeof playerTeamSchema>) => void;
  'game:start': (payload?: In<typeof gameStartSchema>) => void;
  'game:placed': (payload?: In<typeof gamePlacedSchema>) => void;
  'input:flick': (payload: In<typeof inputFlickSchema>) => void;
  'input:tap': (payload: In<typeof inputTapSchema>) => void;
  'input:jump': (payload: In<typeof inputJumpSchema>) => void;
  'input:slide': (payload: In<typeof inputSlideSchema>) => void;
  'input:drive': (payload: In<typeof inputDriveSchema>) => void;
  'game:rematch': (payload?: In<typeof gameRematchSchema>) => void;
  'game:lobby': (payload?: In<typeof gameLobbySchema>) => void;
  'clock:ping': (payload: In<typeof clockPingSchema>, ack: Ack<ClockPingAck>) => void;
}

/** Socket.IO event map, server → client. */
export interface ServerToClientEvents {
  'room:state': (payload: RoomState) => void;
  'game:layout': (payload: GameLayout) => void;
  'game:snap': (payload: GameSnap) => void;
  'game:events': (payload: GameEvents) => void;
  'game:paused': (payload: GamePaused) => void;
  'chase:layout': (payload: ChaseLayout) => void;
  'chase:snap': (payload: ChaseSnap) => void;
  'chase:events': (payload: ChaseEvents) => void;
  'bash:layout': (payload: BashLayout) => void;
  'bash:snap': (payload: BashSnap) => void;
  'bash:events': (payload: BashEvents) => void;
  error: (payload: ErrorMessage) => void;
}

/** Parsed (validated) payload type of a client → server event. */
export type ClientEventData<E extends keyof typeof clientEventSchemas> = z.output<(typeof clientEventSchemas)[E]>;

export type ServerEventPayload<E extends keyof ServerToClientEvents> = Parameters<ServerToClientEvents[E]>[0];
