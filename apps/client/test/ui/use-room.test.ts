import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stand-in for the net layer: a settable server URL and fake clients that record dispose().
const net = vi.hoisted(() => {
  const state = { url: null as string | null, listeners: new Set<(u: string | null) => void>(), created: [] as { url: string; disposed: boolean }[] };
  return state;
});

vi.mock('../../src/net/index.js', () => ({
  getServerUrl: () => net.url,
  setServerUrl: (u: string | null) => {
    net.url = u;
    for (const l of net.listeners) l(u);
  },
  onServerUrlChange: (cb: (u: string | null) => void) => {
    net.listeners.add(cb);
    return () => net.listeners.delete(cb);
  },
  createNetClient: ({ url }: { url: string }) => {
    const rec = { url, disposed: false };
    net.created.push(rec);
    return {
      url,
      getView: () => ({ status: 'idle', session: null, room: null, court: null, paused: null, lastError: null }),
      subscribe: () => () => undefined,
      dispose: () => {
        rec.disposed = true;
      },
    };
  },
}));

const { changeServer, getNetClient } = await import('../../src/ui/use-room.js');

describe('getNetClient (lazy, follows the server URL)', () => {
  beforeEach(() => {
    changeServer(null);
    net.created.length = 0;
  });

  it('is null while no server is known, and creates no client', () => {
    expect(getNetClient()).toBeNull();
    expect(net.created).toHaveLength(0);
  });

  it('creates one client once a URL is known and reuses it', () => {
    changeServer('http://192.168.1.20:3001');
    const a = getNetClient();
    expect(a).not.toBeNull();
    expect(getNetClient()).toBe(a);
    expect(net.created.map((c) => c.url)).toEqual(['http://192.168.1.20:3001']);
  });

  it('disposes the old client and creates a new one when the URL changes', () => {
    changeServer('http://10.0.0.2:3001');
    const a = getNetClient();
    changeServer('http://10.0.0.3:3001');
    const b = getNetClient();
    expect(b).not.toBe(a);
    expect(net.created.map((c) => [c.url, c.disposed])).toEqual([
      ['http://10.0.0.2:3001', true],
      ['http://10.0.0.3:3001', false],
    ]);
    changeServer(null);
    expect(getNetClient()).toBeNull();
    expect(net.created[1]?.disposed).toBe(true);
  });
});
