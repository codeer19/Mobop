import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, MAX_SPEED, buildCourt, type Mood, type Team } from '@mobop/sim';
import { BALL_FACES } from '../../src/assets/manifest.js';
import { ART_1X, artPlacement, courtArtIndex, netEdge } from '../../src/game/court-art.js';
import { BALL_ART, SQUASH_TIME, ballPose, ballSpriteSize, moodFrame } from '../../src/game/ball-pose.js';

const teams = (...t: Team[]) => t.map((team) => ({ team }));
const slices = (...t: Team[]) => t.map((_, i) => courtArtIndex(teams(...t), i) + 1);

describe('court art slice selection', () => {
  it('4 phones use art 1..4', () => expect(slices(0, 0, 1, 1)).toEqual([1, 2, 3, 4]));
  it('2 phones use art 2 and 3 (the two net-side slices)', () => expect(slices(0, 1)).toEqual([2, 3]));
  it('3 phones coral-coral-cyan use 1,2,3', () => expect(slices(0, 0, 1)).toEqual([1, 2, 3]));
  it('3 phones coral-cyan-cyan use 2,3,4', () => expect(slices(0, 1, 1)).toEqual([2, 3, 4]));
  it('a 3 v 1 table keeps team colours (outer coral phones share art 1)', () => expect(slices(0, 0, 0, 1)).toEqual([1, 1, 2, 3]));

  it('puts the net halves on the inner edges of the two phones beside the net', () => {
    const t = teams(0, 0, 1, 1);
    expect([0, 1, 2, 3].map((i) => netEdge(t, i))).toEqual([null, 'right', 'left', null]);
    expect([0, 1].map((i) => netEdge(teams(0, 1), i))).toEqual(['right', 'left']);
  });

  it('places the art floor line on the court floor, scaled to the phone width', () => {
    const court = buildCourt([
      { playerId: 'a', team: 0, widthMm: 70, heightMm: 151.5 },
      { playerId: 'b', team: 1, widthMm: 70, heightMm: 151.5 },
    ]);
    const rect = court.rects[1]!;
    const p = artPlacement(rect, court.floorY);
    const k = rect.w / ART_1X.w;
    expect(p.x).toBe(rect.x);
    expect(p.w).toBe(70);
    expect(p.y + ART_1X.floorFromTop * k).toBeCloseTo(court.floorY);
    expect(p.h).toBeCloseTo(ART_1X.h * k);
  });
});

describe('Bloop face and pose', () => {
  it('maps every sim mood to the face frame of the same name', () => {
    const moods: Mood[] = ['happy', 'excited', 'angry', 'shocked', 'sad', 'mischievous'];
    for (const m of moods) expect(BALL_FACES[moodFrame(m)]).toBe(m);
  });

  it('sizes the sprite so the visible body diameter is 2 R (R = 11 mm: a volleyball-sized Bloop)', () => {
    expect(BALL_RADIUS_MM).toBe(11);
    expect(ballSpriteSize(BALL_RADIUS_MM) * BALL_ART.bodyWidthFraction).toBeCloseTo(22);
  });

  it('is round at rest and stretches along the velocity at speed, keeping area', () => {
    expect(ballPose(0, 0, null)).toMatchObject({ along: 1, across: 1 });
    const p = ballPose(0, MAX_SPEED, null);
    expect(p.angle).toBeCloseTo(Math.PI / 2);
    expect(p.along).toBeGreaterThan(1.1);
    expect(p.along * p.across).toBeCloseTo(1);
  });

  it('an impact squashes first and settles back after SQUASH_TIME', () => {
    const start = ballPose(0, 0, { age: 0, amount: 0.4, angle: Math.PI / 2 });
    expect(start.along).toBeCloseTo(0.6);
    expect(start.across).toBeGreaterThan(1);
    expect(ballPose(0, 0, { age: SQUASH_TIME + 0.01, amount: 0.4, angle: 0 })).toMatchObject({ along: 1, across: 1 });
  });
});
