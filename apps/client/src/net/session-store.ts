import { playerIdSchema, roomCodeSchema, seatTokenSchema } from '@mobop/protocol';

export const SESSION_STORAGE_KEY = 'mobop.session';
/** Keep seat tokens for the most recent rooms only. */
const MAX_ROOMS = 5;

export type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface StoredSession {
  code: string;
  playerId: string;
  seatToken: string;
  name: string;
}

/** In-memory fallback (tests, private browsing with storage disabled). */
export function memoryStorage(): SessionStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

/** `localStorage` when usable, else memory. */
export function defaultStorage(): SessionStorage {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (ls) {
      const probe = `${SESSION_STORAGE_KEY}.probe`;
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    // Storage disabled or quota exceeded.
  }
  return memoryStorage();
}

/** Seat tokens per room code, persisted as JSON `{ [code]: StoredSession }` under `mobop.session`. */
export class SessionStore {
  constructor(private readonly storage: SessionStorage) {}

  get(code: string): StoredSession | null {
    return this.readAll()[code] ?? null;
  }

  put(session: StoredSession): void {
    const all = this.readAll();
    delete all[session.code];
    all[session.code] = session; // re-insert so it becomes the newest
    const codes = Object.keys(all);
    for (const old of codes.slice(0, Math.max(0, codes.length - MAX_ROOMS))) delete all[old];
    this.write(all);
  }

  /** The most recently stored session (the room this phone was last in), or null. */
  latest(): StoredSession | null {
    return Object.values(this.readAll()).at(-1) ?? null;
  }

  remove(code: string): void {
    const all = this.readAll();
    if (!(code in all)) return;
    delete all[code];
    this.write(all);
  }

  private readAll(): Record<string, StoredSession> {
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(SESSION_STORAGE_KEY);
    } catch {
      return {};
    }
    if (!raw) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, StoredSession> = {};
    for (const value of Object.values(parsed as Record<string, unknown>)) {
      const s = parseSession(value);
      if (s) out[s.code] = s;
    }
    return out;
  }

  private write(all: Record<string, StoredSession>): void {
    try {
      if (Object.keys(all).length === 0) this.storage.removeItem(SESSION_STORAGE_KEY);
      else this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage failures: the session still works until reload.
    }
  }
}

/** Storage is user-editable, so entries are validated like any other untrusted input. */
function parseSession(value: unknown): StoredSession | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const code = roomCodeSchema.safeParse(v.code);
  const playerId = playerIdSchema.safeParse(v.playerId);
  const seatToken = seatTokenSchema.safeParse(v.seatToken);
  if (!code.success || !playerId.success || !seatToken.success || typeof v.name !== 'string') return null;
  return { code: code.data, playerId: playerId.data, seatToken: seatToken.data, name: v.name };
}
