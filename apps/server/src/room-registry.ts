import { DEFAULT_GAME_ID, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type GameId } from '@mobop/protocol';
import type { Random, TimerHandle } from './deps.js';
import { Room, type RoomDeps, type RoomSink } from './room.js';

export interface RoomRegistryOptions extends Omit<RoomDeps, 'sink' | 'onEmpty'> {
  sinkFor(code: string): RoomSink;
  /** Empty rooms are deleted after this long (60 000 ms in production). */
  emptyRoomMs: number;
}

/** Random code from the alphabet, using rejection sampling so every letter is equally likely. */
export function randomRoomCode(random: Random): string {
  const n = ROOM_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) {
    for (const b of random.bytes(ROOM_CODE_LENGTH * 2)) {
      if (b < limit && code.length < ROOM_CODE_LENGTH) code += ROOM_CODE_ALPHABET[b % n];
    }
  }
  return code;
}

/** All live rooms, keyed by code. In memory only. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly emptyTimers = new Map<string, TimerHandle>();

  constructor(private readonly o: RoomRegistryOptions) {}

  get count(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** New room for `gameId` (fixed for the room's life). */
  create(gameId: GameId = DEFAULT_GAME_ID): Room {
    let code = randomRoomCode(this.o.random);
    for (let i = 0; this.rooms.has(code); i++) {
      if (i > 10_000) throw new Error('no free room codes');
      code = randomRoomCode(this.o.random);
    }
    const room = new Room(
      code,
      {
        ...this.o,
        sink: this.o.sinkFor(code),
        onEmpty: () => this.scheduleDelete(code),
      },
      gameId,
    );
    this.rooms.set(code, room);
    this.o.log.info('room created', { room: code, game: gameId });
    return room;
  }

  /** A player was seated: cancel a pending deletion. */
  touch(code: string): void {
    const t = this.emptyTimers.get(code);
    if (t) this.o.timers.clearTimeout(t);
    this.emptyTimers.delete(code);
  }

  dispose(): void {
    for (const t of this.emptyTimers.values()) this.o.timers.clearTimeout(t);
    this.emptyTimers.clear();
    for (const r of this.rooms.values()) r.dispose();
    this.rooms.clear();
  }

  private scheduleDelete(code: string): void {
    this.touch(code);
    const t = this.o.timers.setTimeout(() => {
      this.emptyTimers.delete(code);
      const room = this.rooms.get(code);
      if (room && room.size === 0) {
        room.dispose();
        this.rooms.delete(code);
        this.o.log.info('room deleted', { room: code });
      }
    }, this.o.emptyRoomMs);
    this.emptyTimers.set(code, t);
  }
}
