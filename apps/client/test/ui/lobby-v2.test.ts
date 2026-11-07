import { describe, expect, it } from 'vitest';
import type { RoomPlayer, RoomState } from '@mobop/protocol';
import { goalText } from '../../src/ui/hud-logic.js';
import { avatarMap, courtDiagram, lobbyHint, matchFormat } from '../../src/ui/lobby-logic.js';

function player(id: string, slot: number, team: 0 | 1, avatar: RoomPlayer['avatar'] = 'pip'): RoomPlayer {
  return { id, name: id.toUpperCase(), team, ready: true, connected: true, placed: false, slot, avatar, device: { widthMm: 70, heightMm: 150, pxPerMm: 5.6 } };
}
const room = (players: RoomPlayer[]): RoomState => ({ code: 'KZPW', phase: 'lobby', hostId: players[0]?.id ?? 'a', players, rematchVotes: [] });

describe('lobby format (automatic teams)', () => {
  it('reads 1V1 / 1V2 / 2V2 from the teams', () => {
    expect(matchFormat([player('a', 0, 0), player('b', 1, 1)])).toBe('1V1');
    expect(matchFormat([player('a', 0, 0), player('b', 1, 1), player('c', 2, 1)])).toBe('1V2');
    expect(matchFormat([player('a', 0, 0), player('b', 1, 0), player('c', 2, 1), player('d', 3, 1)])).toBe('2V2');
    expect(matchFormat([player('a', 0, 0)])).toBeNull();
    expect(matchFormat([])).toBeNull();
  });
});

describe('lobby court diagram', () => {
  it('lists phones left to right by slot with teams, the net after the coral phones and YOU', () => {
    // join order differs from slot order
    const r = room([player('c', 2, 1), player('a', 0, 0), player('d', 3, 1), player('b', 1, 0)]);
    const d = courtDiagram(r, 'd');
    expect(d.phones.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(d.phones.map((p) => p.team)).toEqual([0, 0, 1, 1]);
    expect(d.phones.map((p) => p.you)).toEqual([false, false, false, true]);
    expect(d.netAfter).toBe(2);
  });

  it('1V2: the net after the single coral phone; no net with one team', () => {
    expect(courtDiagram(room([player('a', 0, 0), player('b', 1, 1), player('c', 2, 1)]), 'a').netAfter).toBe(1);
    expect(courtDiagram(room([player('a', 0, 0)]), 'a').netAfter).toBeNull();
    expect(courtDiagram(room([player('a', 0, 0)]), null).phones[0]!.you).toBe(false);
  });

  it('maps player ids to their slime avatars', () => {
    expect(avatarMap([player('a', 0, 0, 'pip'), player('b', 1, 1, 'jam')])).toEqual({ a: 'pip', b: 'jam' });
  });

  it('no longer tells players to switch teams', () => {
    const r = room([player('a', 0, 0), player('b', 1, 0)]);
    expect(lobbyHint(r, 'a')).not.toMatch(/switch|chip/i);
  });
});

describe('HUD goal pill', () => {
  it('reads FIRST TO N', () => {
    expect(goalText(5)).toBe('FIRST TO 5');
    expect(goalText(0)).toBe('FIRST TO 1');
  });
});
