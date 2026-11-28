import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@mobop/protocol';
import { SERVER_URL_PARAM, normalizeServerUrl } from '../net/server-url.js';

/** A scanned room QR: the room code and, when the QR names one, the game server to join it on. */
export interface JoinQr {
  code: string;
  /** Normalised http(s) game server URL, or null when the QR does not say (bare code, `mobop://join/CODE`). */
  serverUrl: string | null;
}

/** Exactly 4 room-code letters (A–Z without I, L, O), case-insensitive; null otherwise. */
function roomCode(raw: string | null | undefined): string | null {
  if (!raw || raw.length !== ROOM_CODE_LENGTH) return null;
  const code = raw.toUpperCase();
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/**
 * Reads the text of a scanned QR code. Accepted:
 * - `http(s)://<web app>/?join=CODE[&server=URL]`: the join link from `joinLinkFor`. Without `server=`, the
 *   link's own origin (and path) is the game server, because that is the LAN case where the server serves
 *   the client;
 * - `http(s)://<host>/j/CODE`: same rule for the server;
 * - `mobop://join/CODE` and a bare 4-letter code: no server (the current one is used).
 * Anything else (other sites, other schemes, bad codes) is null.
 */
export function parseJoinQr(text: string): JoinQr | null {
  const raw = text.trim();
  const bare = roomCode(raw);
  if (bare) return { code: bare, serverUrl: null };

  const app = /^mobop:\/\/join\/([A-Za-z]+)\/?$/i.exec(raw);
  if (app) {
    const code = roomCode(app[1]);
    return code ? { code, serverUrl: null } : null;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  let code: string | null;
  let basePath: string;
  const path = /^(.*)\/j\/([A-Za-z]+)\/?$/.exec(url.pathname);
  if (url.searchParams.has('join')) {
    code = roomCode(url.searchParams.get('join'));
    basePath = url.pathname;
  } else if (path) {
    code = roomCode(path[2]);
    basePath = path[1] ?? '';
  } else return null;
  if (!code) return null;

  const param = url.searchParams.get(SERVER_URL_PARAM);
  // A `server=` that is present but not an http(s) URL makes the whole QR suspect: reject it.
  if (param !== null) {
    const serverUrl = normalizeServerUrl(param);
    return serverUrl ? { code, serverUrl } : null;
  }
  return { code, serverUrl: normalizeServerUrl(`${url.origin}${basePath}`) };
}
