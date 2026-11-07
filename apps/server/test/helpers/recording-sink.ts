import type { ServerEventPayload, ServerToClientEvents } from '@mobop/protocol';
import type { RoomSink } from '../../src/room.js';

export interface Sent {
  to: string | null;
  event: keyof ServerToClientEvents;
  payload: unknown;
}

export class RecordingSink implements RoomSink {
  sent: Sent[] = [];

  send<E extends keyof ServerToClientEvents>(to: string | null, event: E, payload: ServerEventPayload<E>): void {
    this.sent.push({ to, event, payload });
  }

  of<E extends keyof ServerToClientEvents>(event: E, to?: string | null): ServerEventPayload<E>[] {
    return this.sent
      .filter((s) => s.event === event && (to === undefined || s.to === to))
      .map((s) => s.payload as ServerEventPayload<E>);
  }

  last<E extends keyof ServerToClientEvents>(event: E, to?: string | null): ServerEventPayload<E> | undefined {
    return this.of(event, to).at(-1);
  }

  clear(): void {
    this.sent = [];
  }
}
