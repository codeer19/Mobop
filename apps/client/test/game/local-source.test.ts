import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, PLAYER_RADIUS_MM, buildCourt, createMatch, step, type PlayerBody, type SimState } from '@mobop/sim';
import { BOT_HIT_RANGE_MM, BOT_THINK_TICKS, botIntent } from '../../src/game/local-bot.js';
import { LocalGameSource, PRACTICE_AVATARS, PRACTICE_BOT_ID, PRACTICE_PLAYER_ID, lerpAngle } from '../../src/game/local-source.js';

const court = buildCourt([
  { playerId: PRACTICE_PLAYER_ID, team: 0, widthMm: 70, heightMm: 150 },
  { playerId: PRACTICE_BOT_ID, team: 1, widthMm: 70, heightMm: 150 },
]);
const botRect = court.rects[1]!;
const botStart = (): PlayerBody => createMatch(court, { seed: 1 }).players[1]!;

/** A rally state on a "thinking" tick with the bot slime and the ball placed. */
function rally(ball: SimState['ball'], bot: Partial<PlayerBody> = {}): SimState {
  const s = createMatch(court, { seed: 1 });
  return {
    ...s,
    tick: BOT_THINK_TICKS * 50,
    phase: 'rally',
    phaseTicks: 0,
    serveHoldTicks: 0,
    ball,
    players: [s.players[0]!, { ...botStart(), ...bot }],
  };
}

describe('practice bot (v2 slime)', () => {
  it('dashes along the floor to get under a ball that is over its phone', () => {
    const me = botStart();
    const s = rally({ x: botRect.x + 8, y: 30, vx: 0, vy: 50 });
    const i = botIntent(s, PRACTICE_BOT_ID);
    expect(i?.kind).toBe('flick');
    if (i?.kind !== 'flick') return;
    expect(i.vy).toBe(0); // a run, not a jump
    expect(Math.sign(i.vx)).toBe(Math.sign(botRect.x + 8 - me.x));
  });

  it('swipes up and toward the net when the ball comes down near its head', () => {
    const me = botStart();
    const s = rally({ x: me.x + 3, y: me.y - BOT_HIT_RANGE_MM + 4, vx: 0, vy: 120 });
    const i = botIntent(s, PRACTICE_BOT_ID);
    expect(i?.kind).toBe('flick');
    if (i?.kind !== 'flick') return;
    expect(i.vx).toBeLessThan(0); // cyan is right of the net
    expect(i.vy).toBeLessThan(0);
    expect(i.renderTick).toBe(s.tick);
  });

  it('walks back to the middle of its phone while the ball is on the other side', () => {
    const s = rally({ x: 30, y: 60, vx: 0, vy: 50 }, { x: botRect.x + botRect.w - PLAYER_RADIUS_MM });
    const i = botIntent(s, PRACTICE_BOT_ID);
    expect(i?.kind === 'flick' && i.vx < 0 && i.vy === 0).toBe(true);
    // already in the middle: nothing to do
    expect(botIntent(rally({ x: 30, y: 60, vx: 0, vy: 50 }), PRACTICE_BOT_ID)).toBeNull();
  });

  it('with impulse controls it glides back home and settles there (no oscillation)', () => {
    let s = rally({ x: 30, y: -2000, vx: 0, vy: 0 }, { x: botRect.x + botRect.w - PLAYER_RADIUS_MM });
    s = { ...s, serveHoldTicks: 1e9 };
    let swipes = 0;
    for (let t = 0; t < 180; t++) {
      const i = botIntent(s, PRACTICE_BOT_ID);
      if (i) swipes++;
      s = step(s, i ? [i] : []).state;
    }
    const me = s.players[1]!;
    expect(Math.abs(me.x - (botRect.x + botRect.w / 2))).toBeLessThan(12);
    expect(me.vx).toBe(0);
    expect(swipes).toBeLessThan(6);
  });

  it('is beatable: it only thinks every BOT_THINK_TICKS, never outside a rally, never in the air, never in cooldown', () => {
    const base = rally({ x: botRect.x + 8, y: 30, vx: 0, vy: 50 });
    expect(botIntent({ ...base, tick: base.tick + 1 }, PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent({ ...base, phase: 'countdown' }, PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent({ ...base, paused: true }, PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent({ ...base, cooldownUntil: { [PRACTICE_BOT_ID]: base.tick + 3 } }, PRACTICE_BOT_ID)).toBeNull();
    expect(botIntent(rally({ x: botRect.x + 8, y: 30, vx: 0, vy: 50 }, { onGround: false, y: 80 }), PRACTICE_BOT_ID)).toBeNull();
  });

  it('returns the ball over the net in the real sim', () => {
    let ok = false;
    for (let seed = 1; seed <= 6 && !ok; seed++) {
      const src = new LocalGameSource({ widthMm: 70, heightMm: 150, seed });
      let botHit = false;
      for (let i = 0; i < 60 * 30 && !ok; i++) {
        src.advance();
        for (const { event } of src.drainEvents()) {
          if (event.type === 'hit' && event.playerId === PRACTICE_BOT_ID) botHit = true;
          if (event.type === 'cross' && event.toTeam === 0 && botHit) ok = true;
        }
      }
    }
    expect(ok).toBe(true);
  });
});

describe('LocalGameSource', () => {
  it('exposes a 2-phone court with the player on coral (Bloop) and the bot on cyan (Splash)', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150 });
    expect(src.localPlayerId()).toBe(PRACTICE_PLAYER_ID);
    expect(src.court().rects.map((r) => [r.playerId, r.team])).toEqual([
      [PRACTICE_PLAYER_ID, 0],
      [PRACTICE_BOT_ID, 1],
    ]);
    expect(PRACTICE_AVATARS[PRACTICE_PLAYER_ID]).toBe('bloop');
    expect(PRACTICE_AVATARS[PRACTICE_BOT_ID]).toBe('splash');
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

  it('frames carry every slime and the ball angle, interpolated between ticks', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, bot: false });
    for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) src.advance();
    src.flick({ touchX: 0, touchY: 0, vx: 1500, vy: 0 });
    src.advance();
    src.advance();
    const a = src.simState().players[0]!.x;
    src.sample(0);
    const f = src.sample(1000 / 60 / 2)!; // half a tick in: between the last two states
    const me = f.players.find((p) => p.id === PRACTICE_PLAYER_ID)!;
    expect(f.players.map((p) => p.id)).toEqual([PRACTICE_PLAYER_ID, PRACTICE_BOT_ID]);
    expect(me.x).toBeLessThan(a);
    expect(me.vx).toBeGreaterThan(0);
    expect(me.swinging).toBe(true);
    expect(typeof f.ballAngle).toBe('number');
    const l = src.latest();
    expect(l.players[0]!.x).toBe(a);
    expect(l.ballAngle).toBe(src.simState().ballAngle);
  });

  it('a swipe dashes the practice player (dash event) and a swipe up under the ball hits it', () => {
    // with the bot on, the ball keeps coming back to our side
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, seed: 2 });
    let dashed = false;
    let hit = false;
    for (let i = 0; i < 60 * 30 && !hit; i++) {
      const s = src.simState();
      const me = s.players[0]!;
      if (s.phase === 'rally' && s.ball.x < court.rects[0]!.x + court.rects[0]!.w && s.ball.vy > 0 && me.onGround) {
        const dx = s.ball.x - me.x;
        const dy = s.ball.y - me.y;
        if (Math.hypot(dx, dy) < 45) src.flick({ touchX: me.x, touchY: me.y, vx: 300, vy: -1200 });
        else if (Math.abs(dx) > 6) src.flick({ touchX: me.x, touchY: me.y, vx: Math.sign(dx) * 600, vy: 0 });
      }
      src.advance();
      for (const { event } of src.drainEvents()) {
        if (event.type === 'dash' && event.playerId === PRACTICE_PLAYER_ID) dashed = true;
        if (event.type === 'hit' && event.playerId === PRACTICE_PLAYER_ID) hit = true;
      }
    }
    expect(dashed).toBe(true);
    expect(hit).toBe(true);
  });

  it('latest() is the current authoritative state with no interpolation and no clock advance', () => {
    const src = new LocalGameSource({ widthMm: 70, heightMm: 150, pointsToWin: 1 });
    src.sample(0);
    src.sample((1000 / 60) * 2.5); // 2 ticks plus half a tick of interpolation
    const s = src.simState();
    const l = src.latest();
    expect(l.tick).toBe(s.tick);
    expect(l.ball).toEqual(s.ball);
    expect(src.lastSampled()?.tick).toBeLessThan(l.tick);
    expect(src.simState().tick).toBe(s.tick); // latest() does not step the sim
    for (let i = 0; i < 60 * 120 && src.simState().phase !== 'matchEnd'; i++) src.advance();
    const end = src.latest();
    expect(end.phase).toBe('matchEnd');
    expect(end.winner).not.toBeNull();
    expect(end.score).toEqual([src.simState().score[0], src.simState().score[1]]);
  });

  it('ends a first-to-1 match and restarts cleanly', () => {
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

  it('blends angles the short way round', () => {
    expect(lerpAngle(0.1, 2 * Math.PI - 0.1, 0.5)).toBeCloseTo(0);
    expect(lerpAngle(1, 2, 0.5)).toBeCloseTo(1.5);
  });
});
