import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS } from '@mobop/bash-sim';
import type { RoomPlayer, RoomState } from '@mobop/protocol';
import type { BashFrame, RenderCar } from '../../src/net/contract.js';
import {
  KO_NOTE_MS,
  OUT_BANNER_MS,
  bannerFor,
  bashHudState,
  bashPlayAgainText,
  bashResults,
  bashTimerText,
  driverRows,
  hearts,
  leftText,
  matchTimeText,
  sameBashHud,
} from '../../src/ui/bash-hud-logic.js';
import { hasTeams, lobbyHint, startBlock } from '../../src/ui/lobby-logic.js';
import { parsePractice } from '../../src/ui/deep-link.js';
import { HUD_LAYOUT, tagWidth } from '../../src/ui/bash-hud-logic.js';

function car(id: string, slot: number, o: Partial<RenderCar> = {}): RenderCar {
  const colours = ['red', 'blue', 'green', 'orange'] as const;
  return { playerId: id, colour: colours[slot]!, slot, x: 10, y: 10, vx: 0, vy: 0, angle: 0, spin: 0, state: 'drive', stateTicks: 0, lives: 2, protected: false, kos: 0, ...o };
}
function frame(o: Partial<BashFrame> = {}): BashFrame {
  return { tick: 400, phase: 'battle', phaseTicks: 200, paused: false, line: { x0: 9, y0: 25, x1: 295, y1: 141, r: 21 }, clockTicks: 90 * 60, cars: [car('a', 0), car('b', 1), car('c', 2), car('d', 3)], winner: null, ranking: [], ...o };
}
const names = (id: string) => ({ a: 'Mia', b: 'Leo', c: 'Sami', d: 'Ava' })[id] ?? '?';

function player(id: string, slot: number, o: Partial<RoomPlayer> = {}): RoomPlayer {
  return { id, name: id.toUpperCase(), team: 0, ready: true, connected: true, placed: false, slot, avatar: 'pip', device: { widthMm: 70, heightMm: 150, pxPerMm: 5.6 }, ...o };
}

describe('HUD logic', () => {
  it('timer M:SS from clockTicks, rounded up', () => {
    expect(bashTimerText(90 * 60)).toBe('1:30');
    expect(bashTimerText(48 * 60)).toBe('0:48');
    expect(bashTimerText(1)).toBe('0:01');
    expect(bashTimerText(0)).toBe('0:00');
  });
  it('one tag per car with hearts, OUT, YOU; N LEFT with one colour per car still in', () => {
    const f = frame({ cars: [car('a', 0), car('b', 1, { lives: 1 }), car('c', 2), car('d', 3, { lives: 0, state: 'out' })] });
    const h = bashHudState(f, names, 'b');
    expect(h.tags.map((t) => [t.name, t.lives, t.out, t.you])).toEqual([
      ['Mia', 2, false, false],
      ['Leo', 1, false, true],
      ['Sami', 2, false, false],
      ['Ava', 0, true, false],
    ]);
    expect(h.left).toEqual(['red', 'blue', 'green']);
    expect(leftText(h.left.length)).toBe('3 LEFT');
    expect(hearts(1, 2)).toEqual([true, false]);
    expect(h.timer).toBe('1:30');
    expect(h.overtime).toBe(false);
  });
  it('overtime: no timer, the OVERTIME pill', () => {
    const h = bashHudState(frame({ phase: 'overtime', clockTicks: 0 }), names, 'a');
    expect(h.overtime).toBe(true);
    expect(h.timer).toBeNull();
  });
  it('countdown in the HUD state; equality avoids needless renders', () => {
    const a = bashHudState(frame({ phase: 'countdown', phaseTicks: 10 }), names, 'a');
    expect(a.countdown).toBe(3);
    const b = bashHudState(frame({ phase: 'countdown', phaseTicks: 11 }), names, 'a');
    expect(sameBashHud(a, b)).toBe(true);
    expect(sameBashHud(a, bashHudState(frame({ phase: 'countdown', phaseTicks: 70 }), names, 'a'))).toBe(false);
    expect(bashHudState(null, names, 'a').tags).toEqual([]);
  });
  it('lives above the default (BASH_LIVES) widen every tag to the same hearts', () => {
    const h = bashHudState(frame({ cars: [car('a', 0, { lives: 3 }), car('b', 1, { lives: 1 })] }), names, 'a');
    expect(h.tags.map((t) => t.maxLives)).toEqual([3, 3]);
  });
  it('banners: "RED IS OUT!" on out, a smaller "BLUE KO!" note on a ko with lives left, none on the last ko', () => {
    const colourOf = (id: string) => ({ a: 'red', b: 'blue' })[id] as 'red' | 'blue' | undefined ?? null;
    expect(bannerFor({ type: 'out', playerId: 'a', place: 4 }, colourOf, 1000)).toEqual({ kind: 'out', colour: 'red', text: 'RED IS OUT!', until: 1000 + OUT_BANNER_MS });
    expect(bannerFor({ type: 'ko', playerId: 'b', by: 'a', x: 0, y: 0, livesLeft: 1 }, colourOf, 0)).toEqual({ kind: 'ko', colour: 'blue', text: 'BLUE KO!', until: KO_NOTE_MS });
    expect(bannerFor({ type: 'ko', playerId: 'b', by: 'a', x: 0, y: 0, livesLeft: 0 }, colourOf, 0)).toBeNull();
    expect(bannerFor({ type: 'go' }, colourOf, 0)).toBeNull();
  });
  it('compact layout: the HUD ends above the top rim lip (y 109 at 1x) and tags fit the 390 px frame', () => {
    expect(HUD_LAYOUT.row2Top + HUD_LAYOUT.rowH + 2).toBeLessThanOrEqual(109 + 2);
    expect(HUD_LAYOUT.tagTop).toBeGreaterThanOrEqual(47);
    for (const n of [2, 3, 4]) expect(n * tagWidth(n) + (n - 1) * 4).toBeLessThanOrEqual(390);
    expect([tagWidth(4), tagWidth(3), tagWidth(2)]).toEqual([88, 112, 132]);
  });
});

describe('results', () => {
  it('winner, ranking, KOs, lives and match time from the final frame', () => {
    const f = frame({
      phase: 'over',
      tick: COUNTDOWN_TICKS + 72 * 60 + 30,
      winner: 'a',
      ranking: ['a', 'c', 'b', 'd'],
      cars: [car('a', 0, { kos: 3 }), car('b', 1, { lives: 0, state: 'out', kos: 1 }), car('c', 2, { lives: 0, state: 'out', kos: 1 }), car('d', 3, { lives: 0, state: 'out' })],
    });
    const r = bashResults(f, names, 'b');
    expect(r.headline).toBe('RED WINS!');
    expect(r.colour).toBe('red');
    expect(r.subtitle).toBe('Mia is the last car on the floor');
    expect(r.rows.map((x) => [x.rank, x.name, x.kos, x.lives, x.colour])).toEqual([
      [1, 'Mia', 3, 2, 'red'],
      [2, 'Sami', 1, 0, 'green'],
      [3, 'Leo', 1, 0, 'blue'],
      [4, 'Ava', 0, 0, 'orange'],
    ]);
    expect(r.rows[2]!.you).toBe(true);
    expect(r.matchTime).toBe('1:12');
  });
  it('draw, time-out win and a missing ranking', () => {
    expect(bashResults(frame({ phase: 'over', winner: null }), names, 'a').headline).toBe('DRAW!');
    const timeout = bashResults(frame({ phase: 'over', winner: 'b', cars: [car('a', 0, { lives: 1 }), car('b', 1)] }), names, 'a');
    expect(timeout.headline).toBe('BLUE WINS!');
    expect(timeout.subtitle).toBe('Leo has the most lives left');
    expect(timeout.rows.map((x) => x.playerId)).toEqual(['b', 'a']);
    expect(matchTimeText(0)).toBe('0:00');
    expect(bashPlayAgainText(2, 4)).toBe('2 of 4 want to play again');
    expect(bashPlayAgainText(0, 1)).toBeNull();
  });
});

describe('lobby: seat colour mapping and rules', () => {
  const room = (players: RoomPlayer[]): RoomState => ({ code: 'KZPW', phase: 'lobby', hostId: players[0]!.id, players, rematchVotes: [], gameId: 'bumper-bash' });
  it('colour by seat: red, blue, green, orange in slot order', () => {
    const rows = driverRows([player('c', 2), player('a', 0), player('d', 3), player('b', 1)], 'a', 'b');
    expect(rows.map((r) => [r.id, r.colour])).toEqual([
      ['a', 'red'],
      ['b', 'blue'],
      ['c', 'green'],
      ['d', 'orange'],
    ]);
    expect(rows[0]!.host).toBe(true);
    expect(rows[1]!.you).toBe(true);
  });
  it('seats close up after a leave: seat 2 moves to slot 1 and turns blue', () => {
    const rows = driverRows([player('a', 0), player('c', 1)], 'a', null);
    expect(rows.map((r) => r.colour)).toEqual(['red', 'blue']);
  });
  it('free-for-all: no team rule, team 0 everywhere is fine', () => {
    const r = room([player('a', 0), player('b', 1)]);
    expect(hasTeams(r)).toBe(false);
    expect(startBlock(r)).toBeNull();
    expect(lobbyHint(r, 'a')).toBe('Everyone is ready!');
    expect(hasTeams({ gameId: 'slime-volley' })).toBe(true);
    expect(hasTeams({})).toBe(true);
  });
  it('practice link', () => {
    expect(parsePractice('https://x.test/?practice=bash')).toEqual({ practice: true, game: 'bumper-bash' });
    expect(parsePractice('https://x.test/?practice=bash&bots=3')).toEqual({ practice: true, game: 'bumper-bash', bots: 3 });
    expect(parsePractice('https://x.test/?practice=bash&bots=9')).toEqual({ practice: true, game: 'bumper-bash' });
  });
});
