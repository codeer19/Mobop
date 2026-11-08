import { expect, test } from '@playwright/test';
import { request } from 'node:http';
import { io, type Socket } from 'socket.io-client';
import { BASE } from './support/phone.js';

/** Trust-boundary checks against the running server: schema validation, binding, static file traversal. */

function connect(): Promise<Socket> {
  const s = io(BASE, { transports: ['websocket'], reconnection: false });
  return new Promise((resolve, reject) => {
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function waitFor<T = unknown>(s: Socket, event: string, ms = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    s.once(event, (p: T) => {
      clearTimeout(t);
      resolve(p);
    });
  });
}

function ack<T = Record<string, unknown>>(s: Socket, event: string, payload: unknown): Promise<T> {
  return s.timeout(3000).emitWithAck(event, payload) as Promise<T>;
}

/** Raw HTTP request that keeps the path exactly as given (no URL normalisation). */
function rawGet(path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: 3917, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (c: Buffer) => (body += c.toString('utf8')));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('health endpoint answers "ok"', async () => {
  const r = await rawGet('/health');
  expect(r.status).toBe(200);
  expect(r.body).toBe('ok');
});

test.describe('socket payload validation', () => {
  test('invalid payloads are rejected with an error and do not crash the server', async () => {
    const s = await connect();
    try {
      for (const [event, payload] of [
        ['room:create', { name: 123 }],
        ['room:create', { name: '' }],
        ['room:create', { name: 'bad\u0000name' }],
        ['room:create', { name: 'x'.repeat(300) }],
        ['room:join', { code: 'IOLX', name: 'Eve' }],
        ['room:join', { code: 'ABCD', name: 'Eve', seatToken: 'not-hex' }],
        ['player:ready', { ready: 'yes' }],
        ['input:flick', { touchX: 1e99, touchY: 0, vx: 0, vy: 0, renderTick: 0 }],
        ['input:flick', { touchX: 0, touchY: 0, vx: Number.NaN, vy: 0, renderTick: 0 }],
        ['player:device', { widthMm: 1, heightMm: 1, pxPerMm: 1 }],
      ] as const) {
        const err = waitFor<{ code: string }>(s, 'error');
        // room:create / room:join carry an ack callback; invalid payloads never reach the handler, so no ack is sent.
        s.emit(event, payload);
        expect((await err).code, `${event} ${JSON.stringify(payload).slice(0, 40)}`).toBe('invalid_payload');
      }
    } finally {
      s.disconnect();
    }
    expect((await rawGet('/health')).body).toBe('ok');
  });

  test('actions before joining a room answer not_in_room', async () => {
    const s = await connect();
    try {
      for (const [event, payload] of [
        ['player:ready', { ready: true }],
        ['game:start', {}],
        ['game:placed', {}],
        ['game:rematch', {}],
        ['game:lobby', {}],
      ] as const) {
        const err = waitFor<{ code: string }>(s, 'error');
        s.emit(event, payload);
        expect((await err).code, event).toBe('not_in_room');
      }
    } finally {
      s.disconnect();
    }
  });

  test('only the host can start; a non-host cannot ready for someone else; extra playerId fields are ignored', async () => {
    const host = await connect();
    const guest = await connect();
    try {
      const created = await ack<{ ok: boolean; code: string; playerId: string }>(host, 'room:create', { name: 'Host' });
      expect(created.ok).toBe(true);
      const joined = await ack<{ ok: boolean; playerId: string }>(guest, 'room:join', { code: created.code, name: 'Guest' });
      expect(joined.ok).toBe(true);
      const err = waitFor<{ code: string }>(guest, 'error');
      guest.emit('game:start', {});
      expect((await err).code).toBe('not_host');
      // A forged playerId in the payload must not act for another player: ready flips only the sender's own seat.
      const state = waitFor<{ players: { id: string; ready: boolean }[] }>(host, 'room:state');
      guest.emit('player:ready', { ready: true, playerId: created.playerId });
      const s = await state;
      expect(s.players.find((p) => p.id === created.playerId)?.ready).toBe(false);
      expect(s.players.find((p) => p.id === joined.playerId)?.ready).toBe(true);
    } finally {
      host.disconnect();
      guest.disconnect();
    }
  });

  test('v2: teams are automatic (1v1, 1v2, 2v2) and player:team is rejected with teams_auto, in the lobby and for every team value', async () => {
    const sockets: Socket[] = [];
    try {
      const host = await connect();
      sockets.push(host);
      const created = await ack<{ ok: boolean; code: string; playerId: string }>(host, 'room:create', { name: 'Host' });
      expect(created.ok).toBe(true);
      const states: { players: { id: string; team: number; slot: number }[] }[] = [];
      host.on('room:state', (s: { players: { id: string; team: number; slot: number }[] }) => states.push(s));
      const expected: Record<number, [number, number]> = { 2: [1, 1], 3: [1, 2], 4: [2, 2] };
      for (let n = 2; n <= 4; n++) {
        const g = await connect();
        sockets.push(g);
        const j = await ack<{ ok: boolean }>(g, 'room:join', { code: created.code, name: `G${n}` });
        expect(j.ok).toBe(true);
        await new Promise((r) => setTimeout(r, 150));
        const last = states.at(-1)!;
        expect(last.players, `${n} seated`).toHaveLength(n);
        const coral = last.players.filter((p) => p.team === 0).length;
        expect([coral, n - coral], `${n} players: [Coral, Cyan]`).toEqual(expected[n]);
        // Coral sits on the left slots.
        expect(last.players.filter((p) => p.team === 0).map((p) => p.slot).sort()).toEqual(Array.from({ length: coral }, (_, i) => i));
      }
      const before = JSON.stringify(states.at(-1)!.players.map((p) => [p.id, p.team]));
      for (const team of [0, 1]) {
        const err = waitFor<{ code: string }>(sockets[1]!, 'error');
        sockets[1]!.emit('player:team', { team });
        expect((await err).code, `player:team ${team}`).toBe('teams_auto');
      }
      await new Promise((r) => setTimeout(r, 150));
      expect(JSON.stringify(states.at(-1)!.players.map((p) => [p.id, p.team])), 'teams unchanged after the rejected switches').toBe(before);
    } finally {
      for (const s of sockets) s.disconnect();
    }
  });

  test('a made-up seat token does not take over a seat', async () => {
    const host = await connect();
    const eve = await connect();
    try {
      const created = await ack<{ ok: boolean; code: string; playerId: string; seatToken: string }>(host, 'room:create', { name: 'Host' });
      const forged = await ack<{ ok: boolean; playerId?: string; seatToken?: string }>(eve, 'room:join', {
        code: created.code,
        name: 'Eve',
        seatToken: '0'.repeat(32),
      });
      // A wrong token is treated as a new player (lobby has room), never as the host's seat.
      expect(forged.ok).toBe(true);
      expect(forged.playerId).not.toBe(created.playerId);
      expect(forged.seatToken).not.toBe(created.seatToken);
    } finally {
      host.disconnect();
      eve.disconnect();
    }
  });

  test('an oversized message is dropped without taking the server down', async () => {
    const s = await connect();
    const closed = new Promise<string>((resolve) => s.once('disconnect', (reason) => resolve(reason)));
    s.emit('room:create', { name: 'x'.repeat(40_000) });
    await Promise.race([closed, new Promise((r) => setTimeout(r, 3000))]);
    s.disconnect();
    expect((await rawGet('/health')).body).toBe('ok');
  });
});

test.describe('static file serving', () => {
  test('index and assets are served; unknown extension-less paths fall back to the SPA', async () => {
    const index = await rawGet('/');
    expect(index.status).toBe(200);
    expect(index.body).toContain('<div id="root">');
    const spa = await rawGet('/room/ABCD');
    expect(spa.status).toBe(200);
    expect(spa.body).toContain('<div id="root">');
    expect((await rawGet('/assets/does-not-exist.js')).status).toBe(404);
    expect((await rawGet('/favicon.ico')).status).toBe(404);
  });

  for (const bad of [
    '/../package.json',
    '/../../package.json',
    '/%2e%2e/%2e%2e/package.json',
    '/%2e%2e%2f%2e%2e%2fpackage.json',
    '/..%5c..%5cpackage.json',
    '/assets/../../../package.json',
    '//etc/passwd',
    '/%00',
    '/C:/Windows/win.ini',
    '/assets/%c0%ae%c0%ae/package.json',
  ]) {
    test(`traversal ${bad} never returns files outside the client build`, async () => {
      const r = await rawGet(bad);
      expect(r.body).not.toContain('"name": "mobop"');
      expect(r.body).not.toContain('[fonts]');
      expect(r.body).not.toContain('root:');
      expect([200, 400, 404]).toContain(r.status);
      if (r.status === 200) expect(r.body).toContain('<div id="root">'); // SPA fallback only
    });
  }

  test('dotfiles and source maps are not listed outside assets', async () => {
    const r = await rawGet('/.env');
    expect(r.body).not.toMatch(/SECRET|TOKEN|PASSWORD/i);
  });
});
