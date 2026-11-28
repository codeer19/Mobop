import jsQR from 'jsqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVER_URL_STORAGE_KEY, joinLinkFor } from '../../src/net/index.js';
import { memoryStorage } from '../../src/net/session-store.js';
import { parseJoinQr } from '../../src/ui/join-qr.js';
import { qrModules } from '../../src/ui/qr-matrix.js';

/**
 * Renders a module matrix like QrCard: ink modules on cream, a quiet zone, and optionally the cream Bloop
 * badge over the centre (40 px of the 102 px code area on the 126 px card).
 */
function render(m: boolean[][], { scale = 4, quiet = 4, badge = false } = {}) {
  const n = m.length;
  const size = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4);
  const ink = [0x2a, 0x17, 0x45];
  const cream = [0xff, 0xf9, 0xee];
  const badgeHalf = ((40 / 102) * n * scale) / 2;
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = Math.floor(x / scale) - quiet;
      const j = Math.floor(y / scale) - quiet;
      let dark = i >= 0 && j >= 0 && i < n && j < n && m[j]![i]!;
      if (badge && Math.abs(x - c) < badgeHalf && Math.abs(y - c) < badgeHalf) dark = false;
      const [r, g, b] = dark ? ink : cream;
      const o = (y * size + x) * 4;
      data[o] = r!;
      data[o + 1] = g!;
      data[o + 2] = b!;
      data[o + 3] = 255;
    }
  }
  return { data, size };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('history', { state: null, replaceState: () => {} });
  vi.stubEnv('VITE_SERVER_URL', '');
  vi.stubEnv('VITE_PUBLIC_WEB_URL', '');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('room QR round trip', () => {
  const page = (href: string) => {
    const u = new URL(href);
    vi.stubGlobal('location', { href: u.href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, port: u.port, search: u.search });
  };

  it.each([
    ['LAN', 'http://192.168.1.20:3001/room/KZPW', null],
    ['static host + separate server', 'https://mobop.vercel.app/', 'https://mobop-server.example.net'],
  ])('%s: qrModules(joinLinkFor) decodes with jsQR to the same link, with and without the badge', (_name, href, stored) => {
    if (stored) localStorage.setItem(SERVER_URL_STORAGE_KEY, stored);
    page(href);
    const link = joinLinkFor('KZPW');
    const m = qrModules(link);
    for (const badge of [false, true]) {
      const { data, size } = render(m, { badge });
      const out = jsQR(data, size, size);
      expect(out?.data, `badge=${badge}`).toBe(link);
    }
    expect(parseJoinQr(link)?.code).toBe('KZPW');
  });

  it('the decoded link parses to the room and its server', () => {
    localStorage.setItem(SERVER_URL_STORAGE_KEY, 'https://mobop-server.example.net');
    page('https://mobop.vercel.app/');
    const { data, size } = render(qrModules(joinLinkFor('KZPW')), { badge: true });
    expect(parseJoinQr(jsQR(data, size, size)!.data)).toEqual({ code: 'KZPW', serverUrl: 'https://mobop-server.example.net' });
  });
});
