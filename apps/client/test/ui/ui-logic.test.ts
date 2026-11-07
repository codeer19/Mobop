import { describe, expect, it } from 'vitest';
import type { RoomPlayer, RoomState } from '@mobop/protocol';
import { parseJoinCode, parsePractice, sanitizeCode } from '../../src/ui/deep-link.js';
import { DEFAULT_PX_PER_MM, PX_PER_MM_KEY, computeMetrics, effectivePxPerMm, readPxPerMm, readStoredPxPerMm } from '../../src/ui/device-metrics.js';
import { formatClock, lobbyHint, namePillText, outcomeFor, rosterChanges, startBlock, visibleToasts } from '../../src/ui/lobby-logic.js';
import { pxPerMmFromNative } from '../../src/ui/native-metrics.js';
import { stageLayout } from '../../src/ui/stage-layout.js';
import { tokenVarName } from '../../src/ui/theme.js';

function player(id: string, o: Partial<RoomPlayer> = {}): RoomPlayer {
  return { id, name: id.toUpperCase(), team: 0, ready: true, connected: true, placed: false, slot: 0, avatar: 'pip', device: { widthMm: 70, heightMm: 150, pxPerMm: 5.6 }, ...o };
}
function room(players: RoomPlayer[]): RoomState {
  return { code: 'KZPW', phase: 'lobby', hostId: players[0]?.id ?? 'a', players, rematchVotes: [] };
}

describe('deep links', () => {
  it('reads ?join=CODE and /j/CODE', () => {
    expect(parseJoinCode('https://x.test/?join=kzpw')).toBe('KZPW');
    expect(parseJoinCode('https://mobop.app/j/KZPW')).toBe('KZPW');
    // The QR / share link from net's joinLinkFor().
    expect(parseJoinCode('http://192.168.1.20:3001/?join=ABCD')).toBe('ABCD');
  });

  it('rejects codes with ambiguous letters or the wrong length', () => {
    expect(parseJoinCode('https://x.test/?join=KZPO')).toBeNull();
    expect(parseJoinCode('https://x.test/?join=KZP')).toBeNull();
    expect(parseJoinCode('https://x.test/')).toBeNull();
  });

  it('sanitizes typed codes', () => {
    expect(sanitizeCode('k-z p1wq')).toBe('KZPW');
    expect(sanitizeCode('lio')).toBe('');
  });

  it('parses practice mode', () => {
    expect(parsePractice('https://x.test/?practice=1&to=1')).toEqual({ practice: true, pointsToWin: 1 });
    expect(parsePractice('https://x.test/?practice=1&to=99')).toEqual({ practice: true });
    expect(parsePractice('https://x.test/')).toEqual({ practice: false });
  });
});

describe('device metrics', () => {
  it('derives mm from CSS px and px/mm', () => {
    expect(computeMetrics(392, 840, 5.6)).toEqual({ widthMm: 70, heightMm: 150, pxPerMm: 5.6 });
  });

  it('clamps to the protocol limits (desktop windows)', () => {
    const m = computeMetrics(1920, 1080, 5.6);
    expect(m.widthMm).toBe(200);
  });

  it('reads the calibration from storage with a 5.6 default', () => {
    const store = (v: string | null) => ({ getItem: (k: string) => (k === PX_PER_MM_KEY ? v : null), setItem: () => undefined });
    expect(readPxPerMm(store('6.25'))).toBe(6.25);
    expect(readPxPerMm(store('nope'))).toBe(DEFAULT_PX_PER_MM);
    expect(readPxPerMm(store('99'))).toBe(DEFAULT_PX_PER_MM);
    expect(readPxPerMm(null)).toBe(DEFAULT_PX_PER_MM);
    expect(readStoredPxPerMm(store(null))).toBeNull();
    expect(readStoredPxPerMm(store('6.25'))).toBe(6.25);
  });

  it('uses the native value unless the user moved the slider', () => {
    expect(effectivePxPerMm(null, 6.31)).toBe(6.31);
    expect(effectivePxPerMm(5.9, 6.31)).toBe(5.9);
    expect(effectivePxPerMm(null, null)).toBe(DEFAULT_PX_PER_MM);
  });

  it('reads cssPxPerMm from the DeviceMetrics plugin result', () => {
    expect(pxPerMmFromNative({ xdpi: 420, ydpi: 420, density: 2.625, widthPx: 1080, heightPx: 2340, cssPxPerMm: 6.3 })).toBe(6.3);
    expect(pxPerMmFromNative({ cssPxPerMm: 'x' })).toBeNull();
    expect(pxPerMmFromNative({ cssPxPerMm: 42 })).toBeNull();
    expect(pxPerMmFromNative(null)).toBeNull();
  });
});

describe('lobby rules (mirror the server game:start checks)', () => {
  it('needs 2 players, everyone connected and ready, both teams and all devices', () => {
    expect(startBlock(room([player('a')]))).toBe('not_enough_players');
    expect(startBlock(room([player('a'), player('b', { team: 1, ready: false })]))).toBe('not_all_ready');
    expect(startBlock(room([player('a'), player('b', { team: 1, connected: false })]))).toBe('player_disconnected');
    expect(startBlock(room([player('a'), player('b')]))).toBe('team_empty');
    expect(startBlock(room([player('a'), player('b', { team: 1, device: undefined })]))).toBe('missing_device');
    expect(startBlock(room([player('a'), player('b', { team: 1 })]))).toBeNull();
  });

  it('names who we are waiting for', () => {
    const r = room([player('a'), player('b', { team: 1, ready: false, name: 'Ava' })]);
    expect(lobbyHint(r, 'a')).toBe('Waiting for Ava to get ready…');
    expect(lobbyHint(room([player('a'), player('b', { team: 1 })]), 'b')).toBe('Waiting for A to start…');
  });

  it('reports joins and leaves between states of the same room', () => {
    const before = room([player('a'), player('b')]);
    const after = room([player('a'), player('c')]);
    const d = rosterChanges(before, after);
    expect(d.joined.map((p) => p.id)).toEqual(['c']);
    expect(d.left.map((p) => p.id)).toEqual(['b']);
    expect(rosterChanges(null, after)).toEqual({ joined: [], left: [] });
  });
});

describe('results and HUD helpers', () => {
  it('win / lose from the winner and your team', () => {
    expect(outcomeFor(0, [7, 5], 0)).toBe('win');
    expect(outcomeFor(0, [7, 5], 1)).toBe('lose');
    expect(outcomeFor(null, [3, 4], 1)).toBe('win');
  });

  it('labels the in-game name pill without "You · YOU"', () => {
    expect(namePillText('')).toBe('YOU');
    expect(namePillText('  ')).toBe('YOU');
    expect(namePillText('You')).toBe('YOU');
    expect(namePillText('Mia')).toBe('Mia · YOU');
  });

  it('shows at most 2 toasts, newest last', () => {
    expect(visibleToasts([1, 2, 3])).toEqual([2, 3]);
    expect(visibleToasts([1])).toEqual([1]);
  });

  it('formats the match clock', () => {
    expect(formatClock(180 * 60)).toBe('3:00');
    expect(formatClock(102 * 60)).toBe('1:42');
    expect(formatClock(1)).toBe('0:01');
    expect(formatClock(0)).toBe('0:00');
  });

  it('fits the 390 x 844 frame at 1x and scales down for 360 x 800', () => {
    expect(stageLayout(390, 844, 0, 0).scale).toBe(1);
    expect(stageLayout(360, 800, 0, 0).scale).toBeCloseTo(360 / 390);
    expect(stageLayout(390, 900, 59, 34)).toMatchObject({ extraTop: 12, extraBottom: 0 });
  });

  it('names token custom properties', () => {
    expect(tokenVarName('lime100')).toBe('--lime-100');
    expect(tokenVarName('ink')).toBe('--ink');
  });
});
