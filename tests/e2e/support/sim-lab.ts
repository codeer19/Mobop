/**
 * Offline lab: plays scripted players (support/bot-brain.ts) against the REAL @mobop/sim, with the observation lag a phone
 * has (it renders about `lagTicks` ticks in the past). No browser, so thousands of rallies take seconds.
 *
 *   node node_modules/tsx/dist/cli.mjs tests/e2e/support/sim-lab.ts [phones=2] [seconds=300] [lagTicks=8] [swipeSpeed=1100] [seed=1]
 *
 * Used to (a) tune the in-page bot and (b) measure how hard it is to hit the ball under the v2.1 rules.
 */
import { BALL_RADIUS_MM, PLAYER_RADIUS_MM, buildCourt, createMatch, step, type Court, type Intent, type SimState, type SimEvent } from '@mobop/sim';
import { botStep, type BotMemo, type BrainK } from './bot-brain.js';
import { baseBrainK } from './bot-constants.js';

export function brainConstants(court: Court): BrainK {
  return { ...baseBrainK(), floorY: court.floorY, netX: court.netX, netHalf: court.netHalfWidth, netTopY: court.netTopY, width: court.width };
}
export interface LabResult {
  seconds: number;
  rallies: number;
  hitsPerRally: number[];
  hitsPerPlayer: Record<string, number>;
  /** Ball descents toward a team's side that ended on the floor without a hit by that team (attempts that failed). */
  floors: number;
  events: Record<string, number>;
}

export function runLab(opts: { phones: 2 | 3 | 4; seconds: number; lagTicks: number; swipeSpeed: number; seed: number; miss?: number; awayProb?: number; angleNoiseDeg?: number; speedNoise?: number }): LabResult {
  const teams: (0 | 1)[] = opts.phones === 2 ? [0, 1] : opts.phones === 3 ? [0, 1, 1] : [0, 0, 1, 1];
  const court = buildCourt(teams.map((team, i) => ({ playerId: `p${i + 1}`, team, widthMm: 70, heightMm: 151.5 })));
  const K = brainConstants(court);
  let s: SimState = createMatch(court, { seed: opts.seed, pointsToWin: 9999 });
  const hist: SimState[] = [];
  const hitsPerRally: number[] = [];
  const hitsPerPlayer: Record<string, number> = {};
  const events: Record<string, number> = {};
  let rallyHits = 0;
  const memos: Record<string, BotMemo> = Object.fromEntries(court.rects.map((r) => [r.playerId, { plan: null, lastSwipe: -1e9, skipped: 0 }]));
  const total = Math.round(opts.seconds * 60);
  let rnd = opts.seed >>> 0;
  const rand = (): number => {
    rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
    return rnd / 4294967296;
  };
  for (let tick = 0; tick < total; tick++) {
    hist.push(s);
    if (hist.length > 40) hist.shift();
    const obs = hist[Math.max(0, hist.length - 1 - opts.lagTicks)]!;
    const intents: Intent[] = [];
    for (const [idx, r] of court.rects.entries()) {
      const me = obs.players[idx]!;
      const dir = r.team === 0 ? 1 : -1;
      const mateRect = court.rects[idx - dir];
      const mate = mateRect && mateRect.team === r.team ? { x: mateRect.x, w: mateRect.w } : null;
      const act = botStep(
        K,
        { miss: opts.miss ?? 0, awayProb: opts.awayProb ?? 0, swipeSpeed: opts.swipeSpeed, lead: opts.lagTicks / 60, cooldownMs: 170 },
        {
          live: s.phase === 'rally' && obs.phase === 'rally' && !s.paused,
          me: { x: me.x, y: me.y, vx: me.vx, vy: me.vy, onGround: me.onGround, boosts: me.airBoostsLeft },
          ball: { ...obs.ball },
          rect: { x: r.x, w: r.w, team: r.team },
          mate,
        },
        memos[r.playerId]!,
        (tick * 1000) / 60,
        rand,
      );
      if (!act) continue;
      if (act.hit && (opts.angleNoiseDeg || opts.speedNoise)) {
        // a human is not exact: rotate the swipe and scale its speed
        const rot = ((rand() * 2 - 1) * (opts.angleNoiseDeg ?? 0) * Math.PI) / 180;
        const sc = 1 + (rand() * 2 - 1) * (opts.speedNoise ?? 0);
        const c0 = Math.cos(rot);
        const s0 = Math.sin(rot);
        const nvx = (act.vx * c0 - act.vy * s0) * sc;
        const nvy = (act.vx * s0 + act.vy * c0) * sc;
        act.vx = nvx;
        act.vy = nvy;
      }
      intents.push({ kind: 'flick', playerId: r.playerId, touchX: 0, touchY: 0, vx: act.vx, vy: act.vy, renderTick: s.tick });
    }    const res = step(s, intents);
    s = res.state;
    for (const ev of res.events as SimEvent[]) {
      events[ev.type] = (events[ev.type] ?? 0) + 1;
      if (ev.type === 'hit') {
        rallyHits++;
        hitsPerPlayer[ev.playerId] = (hitsPerPlayer[ev.playerId] ?? 0) + 1;
      } else if (ev.type === 'floor') {
        hitsPerRally.push(rallyHits);
        rallyHits = 0;
      }
    }
  }
  return {
    seconds: opts.seconds,
    rallies: hitsPerRally.length,
    hitsPerRally,
    hitsPerPlayer,
    floors: events['floor'] ?? 0,
    events,
  };
}

function main(): void {
  const [ph, sec, lag, sp, seed, miss, away, ang, spn] = process.argv.slice(2).map(Number);
  const r = runLab({ phones: ((ph ?? 2) as 2 | 3 | 4), seconds: sec ?? 300, lagTicks: lag ?? 8, swipeSpeed: sp ?? 1100, seed: seed ?? 1, miss: miss ?? 0, awayProb: away ?? 0, angleNoiseDeg: ang ?? 0, speedNoise: spn ?? 0 });
  const h = r.hitsPerRally;
  const mean = h.reduce((a, b) => a + b, 0) / Math.max(1, h.length);
  console.log(JSON.stringify({ ...r, hitsPerRally: undefined, meanHitsPerRally: Number(mean.toFixed(2)), maxHits: Math.max(0, ...h), zeroHitRallies: h.filter((x) => x === 0).length }, null, 1));
  console.log('hitsPerRally', h.slice(0, 40).join(' '));
}

if (process.argv[1]?.endsWith('sim-lab.ts')) main();


