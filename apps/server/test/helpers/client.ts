import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerEventPayload, ServerToClientEvents } from '@mobop/protocol';

export type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type S2CName = keyof ServerToClientEvents;

/** A socket.io-client that records everything it receives. */
export class TestClient {
  readonly socket: TestSocket;
  readonly received: { event: S2CName; payload: unknown; at: number }[] = [];

  constructor(url: string) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event: S2CName, payload: unknown) => {
      this.received.push({ event, payload, at: performance.now() });
    });
  }

  connected(): Promise<void> {
    if (this.socket.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.socket.once('connect', () => resolve());
      this.socket.once('connect_error', reject);
    });
  }

  all<E extends S2CName>(event: E): ServerEventPayload<E>[] {
    return this.received.filter((r) => r.event === event).map((r) => r.payload as ServerEventPayload<E>);
  }

  last<E extends S2CName>(event: E): ServerEventPayload<E> | undefined {
    return this.all(event).at(-1);
  }

  /** Resolve with the first message of `event` (already received or future) that matches `pred`. */
  waitFor<E extends S2CName>(
    event: E,
    pred: (p: ServerEventPayload<E>) => boolean = () => true,
    timeoutMs = 3000,
    { onlyNew = false }: { onlyNew?: boolean } = {},
  ): Promise<ServerEventPayload<E>> {
    if (!onlyNew) {
      const hit = this.all(event).find(pred);
      if (hit) return Promise.resolve(hit);
    }
    return new Promise((resolve, reject) => {
      const onError = (e: ServerEventPayload<'error'>): void => {
        if (event !== 'error') {
          cleanup();
          reject(new Error(`server error while waiting for ${event}: ${e.code}: ${e.message}`));
        }
      };
      const listener = (p: ServerEventPayload<E>): void => {
        if (pred(p)) {
          cleanup();
          resolve(p);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`timed out waiting for ${event}`));
      }, timeoutMs);
      const raw = this.socket as unknown as {
        on(e: string, fn: (p: never) => void): void;
        off(e: string, fn: (p: never) => void): void;
      };
      const cleanup = (): void => {
        clearTimeout(timer);
        raw.off(event, listener);
        raw.off('error', onError);
      };
      raw.on(event, listener);
      raw.on('error', onError);
    });
  }

  close(): void {
    this.socket.disconnect();
  }
}
