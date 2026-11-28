/**
 * Where the game server lives. On a LAN the server also serves the web client, so a browser page normally
 * talks to its own origin. The Android app serves its bundle from http://localhost and must be told the
 * server address (QR `?server=`, a settings field, or VITE_SERVER_URL at build time).
 */

export const SERVER_URL_STORAGE_KEY = 'mobop.serverUrl';
export const SERVER_URL_PARAM = 'server';
/** Vite dev (5173) and preview (4173): the page is not served by the game server. */
const VITE_PORTS: ReadonlySet<string> = new Set(['5173', '4173']);
const DEFAULT_SERVER_PORT = 3001;
const HEALTH_TIMEOUT_MS = 3000;

type Loc = Pick<Location, 'href' | 'origin' | 'protocol' | 'hostname' | 'port' | 'search'>;
interface Env {
  location?: Loc;
  localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  history?: Pick<History, 'replaceState' | 'state'>;
  Capacitor?: { isNativePlatform?: () => boolean };
}
const env = (): Env => globalThis as unknown as Env;

/**
 * `http(s)://host[:port][/path]` without a trailing slash, or null if `raw` is not an http(s) URL.
 * A bare `host:port` is read as http.
 */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || url.username || url.password) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

const listeners = new Set<(url: string | null) => void>();

/** Called with the new stored URL (or null) after every `setServerUrl`. Returns an unsubscribe function. */
export function onServerUrlChange(cb: (url: string | null) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function readStored(): string | null {
  try {
    const v = env().localStorage?.getItem(SERVER_URL_STORAGE_KEY);
    return v ? normalizeServerUrl(v) : null;
  } catch {
    return null; // storage disabled
  }
}

/**
 * Stores (or with null, forgets) the server URL in localStorage and notifies subscribers.
 * Throws a TypeError if `url` is not an http(s) URL; use `normalizeServerUrl` to pre-validate user input.
 */
export function setServerUrl(url: string | null): void {
  let value: string | null = null;
  if (url !== null) {
    value = normalizeServerUrl(url);
    if (value === null) throw new TypeError(`Not an http(s) server URL: ${url}`);
  }
  try {
    const storage = env().localStorage;
    if (value === null) storage?.removeItem(SERVER_URL_STORAGE_KEY);
    else storage?.setItem(SERVER_URL_STORAGE_KEY, value);
  } catch {
    // storage disabled: the value still applies to this call's subscribers
  }
  for (const cb of [...listeners]) cb(value);
}

/** Reads `?server=` once: persists a valid value and removes the parameter from the address bar. */
function consumeQueryParam(): string | null {
  const { location, history } = env();
  if (!location?.search) return null;
  let url: URL;
  try {
    url = new URL(location.href);
  } catch {
    return null;
  }
  const raw = url.searchParams.get(SERVER_URL_PARAM);
  if (raw === null) return null;
  const value = normalizeServerUrl(raw);
  url.searchParams.delete(SERVER_URL_PARAM);
  try {
    history?.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // replaceState can throw on exotic origins; the stored value still wins next time
  }
  if (value !== null) setServerUrl(value);
  return value;
}

function isNative(): boolean {
  try {
    return env().Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

/**
 * Game server base URL, or null when running in the native app with nothing configured.
 * Priority: `?server=` → localStorage → VITE_SERVER_URL → page origin (browser served by the game server)
 * → `<host>:3001` (browser on the Vite dev/preview server).
 */
export function getServerUrl(): string | null {
  const fromQuery = consumeQueryParam();
  if (fromQuery) return fromQuery;
  const stored = readStored();
  if (stored) return stored;
  // Written as `import.meta.env.VITE_SERVER_URL` so Vite can replace it statically at build time.
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  const fromEnv = configured ? normalizeServerUrl(configured) : null;
  if (fromEnv) return fromEnv;
  if (isNative()) return null;
  const loc = env().location;
  if (!loc || (loc.protocol !== 'http:' && loc.protocol !== 'https:')) return null;
  if (VITE_PORTS.has(loc.port)) return `${loc.protocol}//${loc.hostname}:${DEFAULT_SERVER_PORT}`;
  return normalizeServerUrl(loc.origin);
}

/**
 * The web app a join link opens: VITE_PUBLIC_WEB_URL (e.g. the https static host) if set, else this page's
 * origin when it is an http(s) browser page, else null (native app: the link must open the server's client).
 */
function publicWebBase(): string | null {
  const configured = import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined;
  const fromEnv = configured ? normalizeServerUrl(configured) : null;
  if (fromEnv) return fromEnv;
  if (isNative()) return null;
  const loc = env().location;
  if (!loc || (loc.protocol !== 'http:' && loc.protocol !== 'https:')) return null;
  return normalizeServerUrl(loc.origin);
}

/**
 * The URL a room QR code (and the share link) encodes, so a phone's normal camera app can open it:
 * `<web app>/?join=CODE`, plus `&server=<game server>` whenever the game server is not the web app's own
 * origin (static web host + separate game server, Vite dev). In LAN mode, where the game server serves the
 * client, this stays `http://<lan>:3001/?join=CODE`.
 */
export function joinLinkFor(code: string): string {
  const server = getServerUrl();
  const base = publicWebBase() ?? server ?? normalizeServerUrl(env().location?.origin ?? '') ?? `http://localhost:${DEFAULT_SERVER_PORT}`;
  const join = `${base}/?join=${encodeURIComponent(code)}`;
  return server !== null && server !== base ? `${join}&${SERVER_URL_PARAM}=${encodeURIComponent(server)}` : join;
}

/** True iff `GET <url>/health` answers 200 with body "ok" within 3 s. */
export async function checkServer(url: string): Promise<boolean> {
  const base = normalizeServerUrl(url);
  if (!base) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/health`, { signal: ctrl.signal, cache: 'no-store' });
    if (res.status !== 200) return false;
    return (await res.text()).trim() === 'ok';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Kept for existing callers: `getServerUrl()` with a localhost fallback. */
export function serverUrlFromLocation(): string {
  return getServerUrl() ?? `http://localhost:${DEFAULT_SERVER_PORT}`;
}
