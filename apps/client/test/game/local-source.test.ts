import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, SERVE_HOLD_TICKS, createMatch, buildCourt, type SimState } from '@mobop/sim';
import { BOT_HIT_BELOW_Y, BOT_SERVE_DELAY_TICKS, BOT_TAP_NEAR_NET_MM, botIntent } from '../../src/game/local-bot.js';
import { LocalGameSource, PRACTICE_BOT_ID, PRACTICE_PLAYER_ID } from '../../src/game/local-source.js';

const court = buildCourt([
  { playerId: PRACTICE_PLAYER_ID, team: 0, widthMm: 70, heightMm: 150 },
  { playerId: PRACTICE_BOT_ID, team: 1, widthMm: 70, heightMm: 150 },
]);
const botRect = court.rects[1]!;

function rally(ball: SimState['ball']): SimState {
  return { ...createMatch(court, { seed: 1 }), phase: 'rally', phaseTicks: 0, ball };
}

describe('practice bot', () => {
  it('taps a falling ball close to the net (a tap always clears it)', () => {
    const s = rally({ x: court.netX + BOT_TAP_NEAR_NET_MM - 5, y: BOT_HIT_BELOW_Y + 10, vx: 0, vy: 120 });
    expect(botIntent(s, PRACTICE_BOT_ID)?.kind).toBe('tap');
  });

  it('serves (a tap) when cyan serves, after a short wait; never serves for coral', () => {
    const waiting = (serving: 0 | 1, heldTicks: number): SimState => ({
      ...createMatch(court, { seed: 1 }),
      phase: 'rally',
      serving,
      serveHoldTicks: SERVE_HOLD_TICKS - heldTicks,
      ball: { x: botRect.x + botRect.w / 2, y: 37.5, vx: 0, vy: 0 },
    });
    expect(botIntent(waiting(1, BOT_SERVE_DELAY_TICKS - 1), PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent(waiting(1, BOT_SERVE_DELAY_TICKS), PRACTICE_BOT_ID)?.kind).toBe('tap');
    const coral = { ...waiting(0, 100), ball: { x: 37, y: 37.5, vx: 0, vy: 0 } };
    expect(botIntent(coral, PRACTICE_BOT_ID)).toBeNull();
  });

  it('flicks a falling ball over its phone back toward the net', () => {
    const s = rally({ x: botRect.x + 50, y: BOT_HIT_BELOW_Y + 10, vx: 0, vy: 120 });
    const i = botIntent(s, PRACTICE_BOT_ID);
    expect(i?.kind).toBe('flick');
    if (i?.kind !== 'flick') return;
    expect(i.vx).toBeLessThan(0); // cyan is right of the net
    expect(i.vy).toBeLessThan(0);
    expect(i.renderTick).toBe(s.tick);
  });

  it('waits while the ball rises, is still high, or is over the other phone or the gap', () => {
    expect(botIntent(rally({ x: botRect.x + 30, y: 90, vx: 0, vy: -50 }), PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent(rally({ x: botRect.x + 30, y: BOT_HIT_BELOW_Y - 5, vx: 0, vy: 50 }), PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent(rally({ x: 30, y: 90, vx: 0, vy: 50 }), PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent(rally({ x: botRect.x - 2, y: 90, vx: 0, vy: 50 }), PRACTICE_BOT_ID)).toBeNull();
  });

  it('does nothing outside a rally', () => {
    const s = { ...rally({ x: botRect.x + 30, y: 90, vx: 0, vy: 50 }), phase: 'countdown' as const };
    expect(botIntent(s, PRACTICE_BOT_ID)).toBeNull();
  });

  it('returns the ball over the net in the real sim', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, seed: 3 });
    let crossedToCoral = false;
    let botHit = false;
    for (let i = 0; i < 60 * 20 && !crossedToCoral; i++) {
      src.advance();
      for (const { event } of src.drainEvents()) {
        if (event.type === 'hit' && event.playerId === PRACTICE_BOT_ID) botHit = true;
        if (event.type === 'cross' && event.toTeam === 0 && botHit) crossedToCoral = true;
      }
    }
    expect(botHit).toBe(true);
    expect(crossedToCoral).toBe(true);
  });
});

describe('LocalGameSource', () => {
  it('exposes a 2-phone court with the player on coral', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150 });
    expect(src.localPlayerId()).toBe(PRACTICE_PLAYER_ID);
    expect(src.court().rects.map((r) => [r.playerId, r.team])).toEqual([
      [PRACTICE_PLAYER_ID, 0],
      [PRACTICE_BOT_ID, 1],
    ]);
  });

  it('advances in fixed 1/60 s steps from the sample clock and returns each event once', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150 });
    expect(src.sample(1000)?.tick).toBe(0);
    for (let t = 1100; t <= 1500; t += 100) src.sample(t);
    const t500 = src.simState().tick;
    expect(t500 === 29 || t500 === 30).toBe(true);
    // A long stall is capped (no spiral of death after a hidden tab).
    src.sample(10_000);
    expect(src.simState().tick).toBe(t500 + 12);
    const ev = src.drainEvents();
    expect(ev.some((e) => e.event.type === 'countdown')).toBe(true);
    expect(src.drainEvents()).toEqual([]);
  });

  it('accepts a player flick that starts at the ball', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, seed: 2 });
    let hit = false;
    for (let i = 0; i < 60 * 30 && !hit; i++) {
      const s = src.simState();
      const mine = s.ball.x < court.rects[0]!.x + court.rects[0]!.w;
      if (s.phase === 'rally' && mine && s.ball.vy > 0) src.flick({ touchX: s.ball.x, touchY: s.ball.y, vx: 600, vy: -900 });
      src.advance();
      hit = src.drainEvents().some((e) => e.event.type === 'hit' && e.event.playerId === PRACTICE_PLAYER_ID);
    }
    expect(hit).toBe(true);
  });

  it('the practice player serves for coral with a tap anywhere on the phone; the bot serves for cyan', () => {
    const servedBy = new Map<0 | 1, string>();
    for (let seed = 1; seed <= 12 && servedBy.size < 2; seed++) {
      const src = new LocalGameSource({ widthMm: 70, heightMm: 150, seed });
      for (let i = 0; i < COUNTDOWN_TICKS; i++) src.advance();
      const s = src.simState();
      expect(s.phase).toBe('rally');
      expect(s.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
      if (s.serving === 0) src.tap({ touchX: 5, touchY: 140 }); // bottom-left corner, far from Bloop
      let hit: string | null = null;
      for (let i = 0; i < SERVE_HOLD_TICKS && !hit; i++) {
        src.advance();
        const h = src.drainEvents().find((e) => e.event.type === 'hit');
        if (h && h.event.type === 'hit') hit = h.event.playerId;
      }
      if (hit) servedBy.set(s.serving, hit);
    }
    expect(servedBy.get(0)).toBe(PRACTICE_PLAYER_ID);
    expect(servedBy.get(1)).toBe(PRACTICE_BOT_ID);
  });

  it('latest() is the current authoritative state with no interpolation and no clock advance', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, pointsToWin: 1 });
    src.sample(0);
    src.sample(1000 / 60 * 2.5); // 2 ticks plus half a tick of interpolation
    const s = src.simState();
    const l = src.latest();
    expect(l.tick).toBe(s.tick);
    expect(l.ball).toEqual(s.ball);
    expect(src.lastSampled()?.tick).toBeLessThan(l.tick);
    expect(src.simState().tick).toBe(s.tick); // latest() does not step the sim
    // At match end it reports the final score and winner straight away.
    for (let i = 0; i < 60 * 120 && src.simState().phase !== 'matchEnd'; i++) src.advance();
    const end = src.latest();
    expect(end.phase).toBe('matchEnd');
    expect(end.winner).not.toBeNull();
    expect(end.score).toEqual([src.simState().score[0], src.simState().score[1]]);
  });

  it('ends a first-to-1 match (an idle player loses the point) and restarts cleanly', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, pointsToWin: 1 });
    let end = null;
    for (let i = 0; i < 60 * 120 && !end; i++) {
      src.advance();
      end = src.drainEvents().find((e) => e.event.type === 'matchEnd') ?? null;
    }
    expect(end).not.toBeNull();
    expect(src.simState().phase).toBe('matchEnd');
    src.restart();
    expect(src.simState().phase).toBe('countdown');
    expect(src.simState().score).toEqual([0, 0]);
  });
});
