import { describe, expect, it, vi } from 'vitest';
import { planScannedJoin } from '../../src/ui/home-logic.js';
import { parseJoinQr } from '../../src/ui/join-qr.js';

describe('parseJoinQr', () => {
  it('reads the joinLinkFor link with server=', () => {
    expect(parseJoinQr('https://mobop.vercel.app/?join=KZPW&server=https%3A%2F%2Fmobop-server.example.net')).toEqual({
      code: 'KZPW',
      serverUrl: 'https://mobop-server.example.net',
    });
    expect(parseJoinQr('http://192.168.1.20:5173/?join=kzpw&server=http%3A%2F%2F192.168.1.20%3A3001%2F')).toEqual({ code: 'KZPW', serverUrl: 'http://192.168.1.20:3001' });
  });

  it('a link without server= names its own origin (LAN: the server serves the client)', () => {
    expect(parseJoinQr('http://192.168.1.20:3001/?join=KZPW')).toEqual({ code: 'KZPW', serverUrl: 'http://192.168.1.20:3001' });
    expect(parseJoinQr('https://games.example.net/mobop/?join=KZPW')).toEqual({ code: 'KZPW', serverUrl: 'https://games.example.net/mobop' });
  });

  it('reads /j/CODE paths', () => {
    expect(parseJoinQr('http://192.168.1.20:3001/j/KZPW')).toEqual({ code: 'KZPW', serverUrl: 'http://192.168.1.20:3001' });
    expect(parseJoinQr('https://games.example.net/mobop/j/kzpw/')).toEqual({ code: 'KZPW', serverUrl: 'https://games.example.net/mobop' });
    expect(parseJoinQr('https://mobop.vercel.app/j/KZPW?server=http%3A%2F%2F10.0.0.9%3A3001')).toEqual({ code: 'KZPW', serverUrl: 'http://10.0.0.9:3001' });
  });

  it('reads mobop://join/CODE and a bare code (no server)', () => {
    expect(parseJoinQr('mobop://join/KZPW')).toEqual({ code: 'KZPW', serverUrl: null });
    expect(parseJoinQr('MOBOP://join/kzpw/')).toEqual({ code: 'KZPW', serverUrl: null });
    expect(parseJoinQr('KZPW')).toEqual({ code: 'KZPW', serverUrl: null });
    expect(parseJoinQr('  kzpw\n')).toEqual({ code: 'KZPW', serverUrl: null });
  });

  it('rejects anything else', () => {
    for (const bad of [
      '',
      'hello world',
      'KZP',
      'KZPWX',
      'KZPI', // I is not in the room-code alphabet
      'ABOL',
      'K2PW',
      'https://example.com/',
      'https://example.com/?join=KZP',
      'https://example.com/?join=KZPWQ',
      'https://example.com/?join=KZPO',
      'https://example.com/j/KZPWQ',
      'https://example.com/x/KZPW',
      'https://example.com/?join=KZPW&server=javascript%3Aalert(1)',
      'ftp://example.com/?join=KZPW',
      'javascript:alert("?join=KZPW")',
      'mobop://join/KZP',
      'mobop://leave/KZPW',
      'WIFI:S:home;T:WPA;P:secret;;',
    ]) {
      expect(parseJoinQr(bad), bad).toBeNull();
    }
  });
});

describe('planScannedJoin', () => {
  const qr = { code: 'KZPW', serverUrl: 'https://mobop-server.example.net' };

  it('same server or no server in the QR: join right away, no health check', async () => {
    const check = vi.fn(async () => true);
    expect(await planScannedJoin(qr, 'https://mobop-server.example.net', check)).toEqual({ kind: 'join', code: 'KZPW', switchTo: null });
    expect(await planScannedJoin({ code: 'KZPW', serverUrl: null }, 'http://10.0.0.9:3001', check)).toEqual({ kind: 'join', code: 'KZPW', switchTo: null });
    expect(check).not.toHaveBeenCalled();
  });

  it('a different server is checked, then switched to', async () => {
    const check = vi.fn(async () => true);
    expect(await planScannedJoin(qr, 'http://10.0.0.9:3001', check)).toEqual({ kind: 'join', code: 'KZPW', switchTo: 'https://mobop-server.example.net' });
    expect(await planScannedJoin(qr, null, check)).toEqual({ kind: 'join', code: 'KZPW', switchTo: 'https://mobop-server.example.net' });
    expect(check).toHaveBeenCalledWith('https://mobop-server.example.net');
  });

  it('an unreachable server is not stored', async () => {
    const check = vi.fn(async () => false);
    expect(await planScannedJoin(qr, 'http://10.0.0.9:3001', check)).toEqual({ kind: 'unreachable', code: 'KZPW', url: 'https://mobop-server.example.net', fallback: true });
    expect(await planScannedJoin(qr, null, check)).toEqual({ kind: 'unreachable', code: 'KZPW', url: 'https://mobop-server.example.net', fallback: false });
  });

  it('no server anywhere: ask for one', async () => {
    expect(await planScannedJoin({ code: 'KZPW', serverUrl: null }, null, async () => true)).toEqual({ kind: 'no_server', code: 'KZPW' });
  });
});
