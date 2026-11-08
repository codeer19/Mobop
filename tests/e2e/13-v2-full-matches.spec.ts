/**
 * v2 acceptance f, h, i: a full match to completion with 2, 3 and 4 separate phones (1v1, 1v2, 2v2) on the dedicated
 * server with POINTS_TO_WIN=3 (port 3918); identical score everywhere; exactly one point per ball-floor contact; serve after
 * every point; rematch. Scripted players (support/bot.ts) rally with swipes, 30% of balls are let go so matches end.
 */
import { expect, test } from '@playwright/test';
import { closeAll, expectNoPageErrors, reachGame, record, sleep, waitFrame, type Phone } from './support/phone.js';
import { startBot, stopBot, botStats } from './support/bot.js';
import { hudLog, watchHud } from './support/hud.js';
import { checkScoring } from './support/invariants.js';
import { resultsAppearances, serverFinalScore, watchResults } from './support/results.js';

const FORMAT: Record<number, { coral: number; cyan: number; text: string }> = {
  2: { coral: 1, cyan: 1, text: '1v1' },
  3: { coral: 1, cyan: 2, text: '1v2' },
  4: { coral: 2, cyan: 2, text: '2v2' },
};

for (const n of [2, 3, 4]) {
  const fmt = FORMAT[n]!;
  test(`f/h/i: ${n} phones (${fmt.text}) play a full match to 3; same final score on every phone; one point per floor contact; serve after each point; rematch`, async ({ browser }) => {
    test.setTimeout(240_000);
    const { phones } = await reachGame(browser, n, { server: 'short', dpr: 1 });
    try {
      const court = phones[0]!.court!;
      const ids = await Promise.all(phones.map((p) => p.playerId()));
      const room = phones[0]!.roomState()!;
      const teamOf = (p: Phone): 0 | 1 => room.players.find((x) => x.id === ids[phones.indexOf(p)])!.team;
      expect(room.players.filter((x) => x.team === 0)).toHaveLength(fmt.coral);
      expect(room.players.filter((x) => x.team === 1)).toHaveLength(fmt.cyan);

      await Promise.all(phones.map(watchHud));
      await Promise.all(phones.map(watchResults));
      for (const p of phones) await startBot(p, { miss: 0.3, awayProb: 0.3 });

      // ---- play to the end ----
      const t0 = Date.now();
      await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 200_000, polling: 150 })));
      const playSeconds = (Date.now() - t0) / 1000;
      const bots = await Promise.all(phones.map(botStats));
      await Promise.all(phones.map(stopBot));

      // ---- f: results on all phones, identical final score, correct win/lose ----
      const finals = phones.map((p) => serverFinalScore(p));
      expect(finals.every((f) => f !== null), 'every phone received matchEnd').toBe(true);
      const final = finals[0]!;
      for (const f of finals) expect(f, 'identical matchEnd on every phone').toEqual(final);
      const [a, b] = final.score.split('-').map(Number) as [number, number];
      expect(Math.max(a, b), 'winner reached 3').toBe(3);
      expect(Math.min(a, b), 'loser below 3').toBeLessThan(3);
      expect(final.winner).toBe(a === 3 ? 0 : 1);
      for (const p of phones) {
        const apps = await resultsAppearances(p);
        expect(apps[0], `${p.label}: results screen only ever showed the final score`).toEqual([final.score]);
        const won = (await p.tid('screen-results-win').count()) === 1;
        expect(won, `${p.label} (team ${teamOf(p)}) win/lose screen`).toBe(teamOf(p) === final.winner);
        const text = await p.page.locator('[data-testid^="screen-results"]').innerText();
        expect(text).toContain(String(a));
        await p.shot(`f-n${n}-results-${won ? 'win' : 'lose'}`);
      }

      // ---- h: score identical on every phone the whole match; exactly one point per floor contact ----
      const logs = await Promise.all(phones.map(hudLog));
      const series = logs.map((l) => l.score.map((s) => s.text).filter((t) => /^\d+-\d+$/.test(t)));
      for (const s of series) expect(s, 'HUD score sequence').toEqual(series[0]);
      const reps = phones.map((p) => checkScoring(p.simEvents(), court));
      const rep = reps[0]!;
      for (const r of reps) expect(r.scoreSeries, 'point sequence identical on every phone').toEqual(rep.scoreSeries);
      // The HUD follows the sim: 0-0 then each point. The final point may be missing: the results screen replaces the HUD at matchEnd.
      const simSeries = ['0-0', ...rep.scoreSeries];
      expect(series[0]!, 'HUD score sequence is a prefix of the sim point sequence').toEqual(simSeries.slice(0, series[0]!.length));
      expect(series[0]!.length, 'HUD showed every point except possibly the final one').toBeGreaterThanOrEqual(simSeries.length - 1);
      expect(rep.floors, 'ball-floor contacts').toBe(rep.points);
      expect(rep.floors).toBe(a + b);
      expect(rep.pointsWithoutFloor).toBe(0);
      expect(rep.floorsWithoutPoint).toBe(0);
      expect(rep.wrongScorer, 'point to the team on the other side of the landing').toBe(0);
      expect(rep.wrongSide, 'floor event team matches the side of the net').toBe(0);
      expect(rep.doublePoints, 'one point per landing').toBe(0);
      expect(rep.badScoreSteps).toBe(0);
      expect(rep.finalScore).toEqual([a, b]);

      // ---- i: the serve restarts after every point, by the team that lost it ----
      const ev = phones[0]!.simEvents();
      const serves = ev.filter((e) => e.ev.type === 'serve');
      const floors = ev.filter((e) => e.ev.type === 'floor');
      expect(serves.length, 'one serve at the start plus one after every non-final point').toBe(rep.points);
      serves.slice(1).forEach((s, k) => {
        expect(s.ev.team, `serve ${k + 2} is by the team whose floor was hit`).toBe(floors[k]!.ev.team);
        expect(s.tick - floors[k]!.tick, `serve ${k + 2} comes after the 1.5 s pause (ticks)`).toBeGreaterThanOrEqual(85);
      });
      const hitters = [...new Set(ev.filter((e) => e.ev.type === 'hit').map((e) => e.ev.playerId as string))];
      const hitsPer = Object.fromEntries(phones.map((p, i) => [p.label, ev.filter((e) => e.ev.type === 'hit' && e.ev.playerId === ids[i]).length]));

      // rematch: every phone votes, the same teams start again at 0-0 with a countdown and a serve
      for (const p of phones) await p.tid('btn-rematch').click();
      for (const p of phones) await p.tid('screen-game').waitFor({ timeout: 15_000 });
      // R6.2: the new match starts at 0-0. Right after the game screen appears a phone may still show the old score for a moment
      // (the HUD polls the interpolator, which is reset only when the new game:layout arrives); measure how long and fail if it lasts.
      const staleSince = Date.now();
      const staleLog: Record<string, unknown>[] = [];
      for (const p of phones) {
        let hud = (await p.hudScore()).join('-');
        if (hud !== '0-0') staleLog.push({ phone: p.label, hud, afterMs: Date.now() - staleSince });
        while (hud !== '0-0' && Date.now() - staleSince < 3000) {
          await sleep(30);
          hud = (await p.hudScore()).join('-');
        }
        if (staleLog.some((s) => s.phone === p.label)) {
          // evidence for the cause: the new match's tick vs the tick of the last point event of the OLD match (hudFromEvents keeps the old
          // score while frame.tick < point.tick, and a new match restarts at tick 0)
          const fr = await p.frame();
          const oldPoints = p.simEvents().filter((e) => e.ev.type === 'point');
          staleLog.push({ phone: p.label, hud: `settled ${hud}`, afterMs: Date.now() - staleSince, frameTick: fr?.tick, frameScore: fr?.score.join('-'), lastPointEventTick: oldPoints.at(-1)?.tick, pointEvents: oldPoints.length });
        }
        expect(hud, `${p.label}: HUD score within 3 s of the rematch screen (stale readings: ${JSON.stringify(staleLog)})`).toBe('0-0');
      }
      if (staleLog.length) record(`rematchStaleHud.n${n}`, { finalScore: final.score, staleLog });
      await waitFrame(phones[0]!, (f) => f.phase === 'rally' && f.score.join('-') === '0-0', 20_000);
      const roomAfter = phones[0]!.roomState()!;
      expect(roomAfter.players.map((x) => `${x.id}:${x.team}`).sort(), 'same teams after rematch').toEqual(room.players.map((x) => `${x.id}:${x.team}`).sort());
      await expect.poll(() => phones[0]!.simEvents().filter((e) => e.ev.type === 'serve').length, { timeout: 8000 }).toBe(rep.points + 1);
      for (const p of phones) await p.shot(`i-n${n}-rematch-rally`);

      record(`match.n${n}`, {
        format: fmt.text,
        playSeconds: Number(playSeconds.toFixed(1)),
        finalScore: final.score,
        winnerTeam: final.winner,
        scoreSeriesHud: series[0],
        scoreSeriesSim: rep.scoreSeries,
        floorEvents: rep.floors,
        pointEvents: rep.points,
        serveEvents: serves.length,
        serveTeams: serves.map((s) => s.ev.team),
        floorTeams: floors.map((f) => f.ev.team),
        hits: ev.filter((e) => e.ev.type === 'hit').length,
        hitsPerPhone: hitsPer,
        distinctHitters: hitters.length,
        slimeLandings: ev.filter((e) => e.ev.type === 'land').length,
        botStats: bots,
        rematch: 'all phones back in a 0-0 countdown, then a serve',
      });
      expectNoPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  });
}

test('f: 1v2 with 3 phones: Coral x1, Cyan x2, and BOTH cyan players can hit the ball', async ({ browser }) => {
  test.setTimeout(170_000);
  const { phones } = await reachGame(browser, 3, { dpr: 1 });
  try {
    const court = phones[0]!.court!;
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    const room = phones[0]!.roomState()!;
    const teams = room.players.map((p) => p.team);
    expect(teams.filter((t) => t === 0), 'Coral players').toHaveLength(1);
    expect(teams.filter((t) => t === 1), 'Cyan players').toHaveLength(2);
    expect(court.rects.map((r) => r.team), 'layout left to right').toEqual([0, 1, 1]);
    const cyanIds = court.rects.filter((r) => r.team === 1).map((r) => r.playerId);
    const innerCyan = cyanIds[0]!;
    for (const [i, p] of phones.entries()) {
      // the inner cyan player keeps passing to the outer one; everyone else plays toward the net
      await startBot(p, { miss: 0.1, awayProb: ids[i] === innerCyan ? 0.85 : 0 });
    }
    const t0 = Date.now();
    const hittersOf = (): Set<string> => new Set(phones[0]!.simEvents().filter((e) => e.ev.type === 'hit').map((e) => e.ev.playerId as string));
    while (Date.now() - t0 < 120_000 && !cyanIds.every((id) => hittersOf().has(id))) await sleep(500);
    await Promise.all(phones.map(stopBot));
    const ev = phones[0]!.simEvents();
    const hitsPer = Object.fromEntries(court.rects.map((r) => [r.playerId.slice(0, 6) + ` (${r.team === 0 ? 'coral' : 'cyan'} slot ${court.rects.indexOf(r) + 1})`, ev.filter((e) => e.ev.type === 'hit' && e.ev.playerId === r.playerId).length]));
    record('f.1v2.bothCyanHit', { seconds: Number(((Date.now() - t0) / 1000).toFixed(1)), hitsPerPlayer: hitsPer, rects: court.rects.map((r) => ({ team: r.team, x: Math.round(r.x), w: Math.round(r.w) })) });
    for (const id of cyanIds) expect(hittersOf().has(id), `cyan player ${id.slice(0, 6)} hit the ball`).toBe(true);
    for (const p of phones) await p.shot('f-1v2-rally');
    expectNoPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});
