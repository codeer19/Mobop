import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SERVER_URL_STORAGE_KEY,
  checkServer,
  getServerUrl,
  joinLinkFor,
  normalizeServerUrl,
  onServerUrlChange,
  serverUrlFromLocation,
  setServerUrl,
} from '../../src/net/index.js';
import { memoryStorage } from '../../src/net/session-store.js';

function fakeLocation(href: string): Pick<Location, 'href' | 'origin' | 'protocol' | 'hostname' | 'port' | 'search'> {
  const u = new URL(href);
  return { href: u.href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, port: u.port, search: u.search };
}

let storage: ReturnType<typeof memoryStorage>;
let replaced: string[];

function page(href: string, { native = false }: { native?: boolean } = {}): void {
  vi.stubGlobal('location', fakeLocation(href));
  vi.stubGlobal('Capacitor', native ? { isNativePlatform: () => true } : undefined);
}

beforeEach(() => {
  storage = memoryStorage();
  replaced = [];
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) });
  vi.stubEnv('VITE_SERVER_URL', '');
  vi.stubEnv('VITE_PUBLIC_WEB_URL', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('normalizeServerUrl', () => {
  it('accepts http(s) and strips trailing slashes, query and hash', () => {
    expect(normalizeServerUrl('http://192.168.1.20:3001/')).toBe('http://192.168.1.20:3001');
    expect(normalizeServerUrl(' https://play.example.com/mobop// ')).toBe('https://play.example.com/mobop');
    expect(normalizeServerUrl('http://h:3001/?a=1#x')).toBe('http://h:3001');
    expect(normalizeServerUrl('192.168.1.20:3001')).toBe('http://192.168.1.20:3001');
  });
  it('rejects other schemes, credentials and garbage', () => {
    for (const bad of ['', 'ftp://h', 'javascript:alert(1)', 'file:///etc', 'ws://h:3001', 'http://u:p@h', 'http://']) {
      expect(normalizeServerUrl(bad), bad).toBeNull();
    }
  });
});

describe('getServerUrl priority', () => {
  it('(a) ?server= wins, is persisted and stripped from the address bar', () => {
    storage.setItem(SERVER_URL_STORAGE_KEY, 'http://10.0.0.9:3001');
    page('http://localhost/?server=http%3A%2F%2F192.168.1.20%3A3001%2F&join=ABCD#x', { native: true });
    expect(getServerUrl()).toBe('http://192.168.1.20:3001');
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBe('http://192.168.1.20:3001');
    expect(replaced).toEqual(['/?join=ABCD#x']);
  });

  it('(a) an invalid ?server= is stripped and ignored', () => {
    page('http://localhost/?server=javascript:alert(1)', { native: true });
    expect(getServerUrl()).toBeNull();
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBeNull();
    expect(replaced).toEqual(['/']);
  });

  it('(b) localStorage beats VITE_SERVER_URL and the page origin', () => {
    vi.stubEnv('VITE_SERVER_URL', 'http://env-host:3001');
    storage.setItem(SERVER_URL_STORAGE_KEY, 'http://10.0.0.9:3001/');
    page('http://192.168.1.20:3001/');
    expect(getServerUrl()).toBe('http://10.0.0.9:3001');
    expect(replaced).toEqual([]);
  });

  it('(b) ignores a tampered stored value', () => {
    storage.setItem(SERVER_URL_STORAGE_KEY, 'javascript:alert(1)');
    page('http://192.168.1.20:3001/');
    expect(getServerUrl()).toBe('http://192.168.1.20:3001');
  });

  it('(c) VITE_SERVER_URL applies, also on native', () => {
    vi.stubEnv('VITE_SERVER_URL', 'http://env-host:3001/');
    page('http://localhost/', { native: true });
    expect(getServerUrl()).toBe('http://env-host:3001');
  });

  it('(d) a browser page served by the game server uses its own origin', () => {
    page('http://192.168.1.20:3001/j/ABCD');
    expect(getServerUrl()).toBe('http://192.168.1.20:3001');
    page('https://play.example.com/');
    expect(getServerUrl()).toBe('https://play.example.com');
  });

  it('(e) a browser on the Vite dev or preview port uses <host>:3001', () => {
    page('http://192.168.1.20:5173/');
    expect(getServerUrl()).toBe('http://192.168.1.20:3001');
    page('http://localhost:4173/room/ABCD');
    expect(getServerUrl()).toBe('http://localhost:3001');
  });

  it('(f) native with nothing configured is null; serverUrlFromLocation falls back to localhost', () => {
    page('http://localhost/', { native: true });
    expect(getServerUrl()).toBeNull();
    expect(serverUrlFromLocation()).toBe('http://localhost:3001');
  });

  it('works without browser globals (node)', () => {
    vi.stubGlobal('location', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(getServerUrl()).toBeNull();
    expect(serverUrlFromLocation()).toBe('http://localhost:3001');
  });
});

describe('setServerUrl / onServerUrlChange', () => {
  it('stores, removes and notifies', () => {
    page('http://localhost/', { native: true });
    const seen: (string | null)[] = [];
    const off = onServerUrlChange((u) => seen.push(u));
    setServerUrl('http://192.168.1.20:3001/');
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBe('http://192.168.1.20:3001');
    expect(getServerUrl()).toBe('http://192.168.1.20:3001');
    setServerUrl(null);
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBeNull();
    expect(getServerUrl()).toBeNull();
    off();
    setServerUrl('http://10.0.0.9:3001');
    expect(seen).toEqual(['http://192.168.1.20:3001', null]);
  });

  it('throws on a non-http(s) URL and leaves storage alone', () => {
    storage.setItem(SERVER_URL_STORAGE_KEY, 'http://10.0.0.9:3001');
    expect(() => setServerUrl('ftp://x')).toThrow(TypeError);
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBe('http://10.0.0.9:3001');
  });
});

describe('joinLinkFor', () => {
  it('native without VITE_PUBLIC_WEB_URL: the game server web client, no server= (it is the base)', () => {
    page('http://localhost/', { native: true });
    setServerUrl('http://192.168.1.20:3001');
    expect(joinLinkFor('KZPW')).toBe('http://192.168.1.20:3001/?join=KZPW');
  });
  it('native with nothing configured falls back to the page origin', () => {
    page('http://localhost/', { native: true });
    expect(joinLinkFor('KZPW')).toBe('http://localhost/?join=KZPW');
  });
  it('LAN mode: a page served by the game server links to itself, no server=', () => {
    page('http://192.168.1.20:3001/room/KZPW');
    expect(joinLinkFor('KZPW')).toBe('http://192.168.1.20:3001/?join=KZPW');
  });
  it('static https host + separate game server: page origin plus an encoded server=', () => {
    storage.setItem(SERVER_URL_STORAGE_KEY, 'https://mobop-server.example.net');
    page('https://mobop.vercel.app/');
    expect(joinLinkFor('KZPW')).toBe('https://mobop.vercel.app/?join=KZPW&server=https%3A%2F%2Fmobop-server.example.net');
  });
  it('VITE_PUBLIC_WEB_URL wins over the page origin, also inside the APK', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_URL', 'https://mobop.vercel.app/');
    vi.stubEnv('VITE_SERVER_URL', 'http://192.168.1.20:3001');
    page('http://localhost/', { native: true });
    expect(joinLinkFor('KZPW')).toBe('https://mobop.vercel.app/?join=KZPW&server=http%3A%2F%2F192.168.1.20%3A3001');
    page('http://192.168.1.20:5173/');
    expect(joinLinkFor('KZPW')).toBe('https://mobop.vercel.app/?join=KZPW&server=http%3A%2F%2F192.168.1.20%3A3001');
  });
  it('VITE_PUBLIC_WEB_URL equal to the game server: no server=', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_URL', 'https://play.example.com');
    page('https://play.example.com/');
    expect(joinLinkFor('KZPW')).toBe('https://play.example.com/?join=KZPW');
  });
  it('Vite dev page: dev origin plus the :3001 server', () => {
    page('http://192.168.1.20:5173/');
    expect(joinLinkFor('KZPW')).toBe('http://192.168.1.20:5173/?join=KZPW&server=http%3A%2F%2F192.168.1.20%3A3001');
  });
  it('a server with a path is kept whole', () => {
    storage.setItem(SERVER_URL_STORAGE_KEY, 'https://games.example.net/mobop');
    page('https://mobop.vercel.app/');
    expect(joinLinkFor('KZPW')).toBe('https://mobop.vercel.app/?join=KZPW&server=https%3A%2F%2Fgames.example.net%2Fmobop');
  });
});

describe('opening a join link with join= and server=', () => {
  it('stores the server before the join code is read, and the join code survives the strip', async () => {
    const { parseJoinCode } = await import('../../src/ui/deep-link.js');
    const link = 'https://mobop.vercel.app/?join=KZPW&server=https%3A%2F%2Fmobop-server.example.net';
    page(link);
    // App.tsx order: getNetClient() → getServerUrl() consumes server=, then parseJoinCode(location.href).
    expect(getServerUrl()).toBe('https://mobop-server.example.net');
    expect(storage.getItem(SERVER_URL_STORAGE_KEY)).toBe('https://mobop-server.example.net');
    expect(replaced).toEqual(['/?join=KZPW']);
    expect(parseJoinCode(`https://mobop.vercel.app${replaced[0]}`)).toBe('KZPW');
    // later reads (another render, a new page) keep the stored server
    page(`https://mobop.vercel.app${replaced[0]}`);
    expect(getServerUrl()).toBe('https://mobop-server.example.net');
  });
});

describe('checkServer', () => {
  it('is true only for 200 + "ok"', async () => {
    const fetchMock = vi.fn(async (input: string) =>
      input === 'http://good:3001/health' ? new Response('ok', { status: 200 }) : new Response('nope', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await checkServer('http://good:3001/')).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('http://good:3001/health', expect.objectContaining({ signal: expect.anything() }));
    expect(await checkServer('http://other:3001')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { status: 500 })));
    expect(await checkServer('http://good:3001')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))));
    expect(await checkServer('http://good:3001')).toBe(false);
    expect(await checkServer('not a url at all ::')).toBe(false);
  });

  it('gives up after 3 s', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      ),
    );
    const result = checkServer('http://slow:3001');
    await vi.advanceTimersByTimeAsync(2999);
    let settled = false;
    void result.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(false);
  });
});
