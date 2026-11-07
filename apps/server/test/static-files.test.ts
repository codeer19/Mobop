import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startGameServer, type GameServer } from '../src/game-server.js';
import type { Logger } from '../src/deps.js';
import { lanUrls } from '../src/lan.js';
import { DEFAULT_CLIENT_DIST, clientDistFromEnv, resolveRequestPath } from '../src/static-files.js';

const SECRET = 'TOP-SECRET-OUTSIDE-DIST';
const INDEX = '<!doctype html><title>MOBOP</title>';

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Raw HTTP GET: unlike fetch, it sends the path exactly as written (no `..` normalisation). */
function rawGet(port: number, rawPath: string, headers: Record<string, string> = {}, method = 'GET'): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: rawPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    req.on('error', reject);
    req.end();
  });
}

function recordingLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  return { lines, info: (m) => lines.push(m), warn: (m) => lines.push(m) };
}

let tmp: string;
let dist: string;
let server: GameServer;

beforeAll(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), 'mobop-static-'));
  dist = path.join(tmp, 'dist');
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  writeFileSync(path.join(tmp, 'package.json'), SECRET);
  writeFileSync(path.join(tmp, 'x'), SECRET);
  writeFileSync(path.join(dist, 'index.html'), INDEX);
  writeFileSync(path.join(dist, 'manifest.webmanifest'), '{"name":"MOBOP"}');
  writeFileSync(path.join(dist, 'icon.svg'), '<svg/>');
  writeFileSync(path.join(dist, 'assets', 'index-AbC123.js'), 'console.log(1)');
  writeFileSync(path.join(dist, 'assets', 'index-AbC123.css'), 'body{}');
  writeFileSync(path.join(dist, 'assets', 'bloop-XyZ.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(path.join(dist, 'assets', 'lilita-one-Q1.ttf'), 'ttf');
  writeFileSync(path.join(dist, 'assets', 'atlas-Q2.json'), '{}');
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    clientDist: dist,
    corsOrigin: ['http://192.168.1.20:5173'],
    log: recordingLogger(),
  });
});

afterAll(async () => {
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('static client serving', () => {
  it('serves index.html at / with no-cache', async () => {
    const res = await rawGet(server.port, '/');
    expect(res.status).toBe(200);
    expect(res.body).toBe(INDEX);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it.each([
    ['/assets/index-AbC123.js', 'text/javascript; charset=utf-8'],
    ['/assets/index-AbC123.css', 'text/css; charset=utf-8'],
    ['/assets/bloop-XyZ.png', 'image/png'],
    ['/assets/lilita-one-Q1.ttf', 'font/ttf'],
    ['/assets/atlas-Q2.json', 'application/json; charset=utf-8'],
  ])('serves %s as %s with a long immutable cache', async (p, type) => {
    const res = await rawGet(server.port, p);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(type);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves root files (svg, webmanifest) with revalidation', async () => {
    const svg = await rawGet(server.port, '/icon.svg');
    expect(svg.headers['content-type']).toBe('image/svg+xml');
    expect(svg.headers['cache-control']).toBe('no-cache');
    const mf = await rawGet(server.port, '/manifest.webmanifest?v=1');
    expect(mf.status).toBe(200);
    expect(mf.headers['content-type']).toBe('application/manifest+json; charset=utf-8');
  });

  it('falls back to index.html for app routes such as /j/ABCD', async () => {
    for (const p of ['/j/ABCD', '/room/KZPW', '/play', '/j/ABCD?x=1', '/assets-like']) {
      const res = await rawGet(server.port, p);
      expect(res.status, p).toBe(200);
      expect(res.body, p).toBe(INDEX);
      expect(res.headers['cache-control'], p).toBe('no-cache');
    }
  });

  it('returns 404 for missing files under /assets and missing files with an extension', async () => {
    expect((await rawGet(server.port, '/assets/missing-123.js')).status).toBe(404);
    expect((await rawGet(server.port, '/assets/')).status).toBe(404);
    expect((await rawGet(server.port, '/favicon.ico')).status).toBe(404);
  });

  it('answers HEAD without a body', async () => {
    const res = await rawGet(server.port, '/assets/index-AbC123.js', {}, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.headers['content-length']).toBe(String('console.log(1)'.length));
    expect(res.body).toBe('');
  });

  it.each([
    '/../package.json',
    '/%2e%2e/',
    '/%2e%2e/package.json',
    '/%2E%2E%2Fpackage.json',
    '/assets/../../x',
    '/assets/%2e%2e/%2e%2e/x',
    '/..%5c..%5cx',
    '/%5c..%5cx',
    '//etc/passwd',
    '/C:/Windows/win.ini',
    '/assets/%00.js',
    '/%E0%A4%A',
  ])('rejects traversal attempt %s without leaking files', async (p) => {
    const res = await rawGet(server.port, p);
    expect([400, 404]).toContain(res.status);
    expect(res.body).not.toContain(SECRET);
  });

  it('keeps /health working with CORS for the Android app and allowed LAN origins', async () => {
    const app = await rawGet(server.port, '/health', { origin: 'http://localhost' });
    expect(app.status).toBe(200);
    expect(app.body).toBe('ok');
    expect(app.headers['access-control-allow-origin']).toBe('http://localhost');
    const lan = await rawGet(server.port, '/health', { origin: 'http://192.168.1.20:5173' });
    expect(lan.headers['access-control-allow-origin']).toBe('http://192.168.1.20:5173');
    const other = await rawGet(server.port, '/health', { origin: 'http://evil.example' });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows the Android app origin on the Socket.IO handshake', async () => {
    const res = await rawGet(server.port, '/socket.io/?EIO=4&transport=polling', { origin: 'http://localhost' });
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost');
  });
});

describe('missing dist folder', () => {
  it('logs a hint once and keeps /health and sockets working', async () => {
    const log = recordingLogger();
    const missing = path.join(tmp, 'no-such-dist');
    const s = await startGameServer({ port: 0, host: '127.0.0.1', clientDist: missing, log });
    try {
      expect((await rawGet(s.port, '/')).status).toBe(404);
      expect((await rawGet(s.port, '/j/ABCD')).status).toBe(404);
      expect((await rawGet(s.port, '/assets/a.js')).status).toBe(404);
      const hints = log.lines.filter((l) => l.includes('web client not found'));
      expect(hints).toHaveLength(1);
      expect(hints[0]).toContain(missing);
      expect((await rawGet(s.port, '/health')).body).toBe('ok');
      const poll = await rawGet(s.port, '/socket.io/?EIO=4&transport=polling');
      expect(poll.status).toBe(200);
      expect(poll.body).toContain('"sid"');
    } finally {
      await s.close();
    }
  });

  it('starts serving once the client is built, without a restart', async () => {
    const later = path.join(tmp, 'built-later');
    const s = await startGameServer({ port: 0, host: '127.0.0.1', clientDist: later, log: recordingLogger() });
    try {
      expect((await rawGet(s.port, '/')).status).toBe(404);
      mkdirSync(later);
      writeFileSync(path.join(later, 'index.html'), INDEX);
      expect((await rawGet(s.port, '/')).body).toBe(INDEX);
    } finally {
      await s.close();
    }
  });
});

describe('helpers', () => {
  it('resolveRequestPath accepts normal paths and rejects traversal', () => {
    expect(resolveRequestPath('/assets/a.js?x=1')).toEqual({ ok: true, rel: 'assets/a.js' });
    expect(resolveRequestPath('/')).toEqual({ ok: true, rel: '' });
    expect(resolveRequestPath('/a%20b.png')).toEqual({ ok: true, rel: 'a b.png' });
    for (const bad of ['/../x', '/%2e%2e', '/a/./b', 'x', '//x', '/a%2fb', '/a%5cb', '/c:', '/%zz']) {
      expect(resolveRequestPath(bad).ok, bad).toBe(false);
    }
  });

  it('defaults to apps/client/dist and honours CLIENT_DIST', () => {
    expect(DEFAULT_CLIENT_DIST.replaceAll('\\', '/')).toMatch(/apps\/client\/dist\/?$/);
    expect(clientDistFromEnv({})).toBe(DEFAULT_CLIENT_DIST);
    expect(clientDistFromEnv({ CLIENT_DIST: tmp })).toBe(path.resolve(tmp));
  });

  it('lanUrls lists non-internal IPv4 addresses only', () => {
    const urls = lanUrls(3001, {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true, netmask: '', mac: '', cidr: null }],
      wifi: [
        { address: '192.168.1.20', family: 'IPv4', internal: false, netmask: '', mac: '', cidr: null },
        { address: 'fe80::1', family: 'IPv6', internal: false, netmask: '', mac: '', cidr: null, scopeid: 0 },
      ],
    });
    expect(urls).toEqual(['http://192.168.1.20:3001']);
  });
});
