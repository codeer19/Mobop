/**
 * Ghost Chase sim lab. Run: npx tsx packages/chase-sim/scripts/lab.ts
 * Prints the per-track speed curve, the handoff lead metric, obstacle spacing, per-phone counts, the kind
 * distribution, the first obstacles and bot survival. Everything is measured through step().
 */
import {
  COUNTDOWN_TICKS,
  OBSTACLES,
  OBSTACLE_KINDS,
  TICK_HZ,
  UNLOCK_TIER2_MM,
  UNLOCK_TIER3_MM,
  buildTrack,
  obstacleHitbox,
  runStartX,
  scoreMetres,
  slotAt,
  speedCapFor,
  trackSpeedAt,
  wrapX,
  type ObstacleKind,
  type Track,
} from '../src/index.js';
import { analyseRun, playBot, ruleViolations, slots, type RunAnalysis } from '../test/helpers.js';

declare const console: { log(...args: unknown[]): void };
declare const performance: { now(): number };

const f = (n: number, d = 1): string => n.toFixed(d);
const s60 = (ticks: number): string => f(ticks / TICK_HZ, 2);
const MIN5 = 300 * TICK_HZ;

const layouts: [number[], number][] = [
  [[70, 70, 70, 70], 8],
  [[70, 70], 8],
  [[75, 75, 75], 8],
  [[55, 80], 0],
  [[62, 75, 58], 15],
  [[80, 55, 80, 55], 3],
  [[55], 8],
  [[80, 80, 80, 80], 15],
];
const name = (w: number[], g: number): string => `${w.join('/')} gap ${g}`;

// 1. Speed per track.
console.log('== Forward speed per track (mm/s) at run time t ==');
console.log('track                     start   30s    60s    90s   120s   180s   240s   300s   cap');
for (const [w, g] of layouts) {
  const tr = buildTrack(slots(w), { gapMm: g });
  const at: number[] = [];
  let d = 0;
  for (let k = 0; k <= MIN5; k++) {
    if (k % (30 * TICK_HZ) === 0) at.push(trackSpeedAt(tr, d));
    d += trackSpeedAt(tr, d) / TICK_HZ;
  }
  const pick = [0, 1, 2, 3, 4, 6, 8, 10].map((i) => f(at[i]!).padStart(6)).join(' ');
  console.log(`${name(w, g).padEnd(24)} ${pick}  ${f(speedCapFor(tr)).padStart(6)}`);
}

function phoneOf(tr: Track, x: number): number {
  return slotAt(tr, wrapX(tr, x));
}

function report(a: RunAnalysis, label: string): void {
  const tr = a.track;
  const list = a.list;
  console.log(`\n== ${label}: ${list.length} obstacles in 5 min ==`);
  // Handoff lead (latest feasible action - start of the acting phone's control period).
  const leads = list.map((x) => x.l - x.hs);
  const margins = list.map((x) => x.l - x.hs - x.react);
  const sorted = [...leads].sort((p, q) => p - q);
  const first60 = list.filter((x) => x.l < 60 * TICK_HZ).map((x) => x.l - x.hs);
  if (tr.rects.length > 1) {
    console.log(
      `control time before the LATEST feasible action: min ${s60(sorted[0]!)} s, median ${s60(sorted[Math.floor(sorted.length / 2)]!)} s; ` +
        `first 60 s min ${s60(Math.min(...first60))} s; min (lead - reaction(d)) ${s60(Math.min(...margins))} s`,
    );
  } else {
    console.log('control time: n/a (one phone, no handoffs)');
  }
  const split = list.filter((x) => x.e < x.hs).length;
  console.log(`windows split by a handoff: ${split}; rule violations: ${ruleViolations(a).length}`);
  // Spacing over time.
  console.log('time       obstacles  spacing s (min / mean / max)  lead s (min / mean)  speed');
  for (let w0 = 0; w0 < 300; w0 += 30) {
    const inW = list.map((x, i) => ({ x, i })).filter(({ x }) => x.l >= w0 * TICK_HZ && x.l < (w0 + 30) * TICK_HZ);
    if (inW.length === 0) continue;
    const gaps = inW.filter(({ i }) => i > 0).map(({ x, i }) => (x.l - list[i - 1]!.l) / TICK_HZ);
    const ld = inW.map(({ x }) => (x.l - x.hs) / TICK_HZ);
    const sp = a.states[Math.min(a.states.length - 1, (w0 + 15) * TICK_HZ)]!.speed;
    const mean = (v: number[]): number => v.reduce((p, c) => p + c, 0) / v.length;
    console.log(
      `${String(w0).padStart(3)}-${String(w0 + 30).padEnd(4)}s  ${String(inW.length).padStart(5)}      ` +
        `${gaps.length ? `${f(Math.min(...gaps), 2)} / ${f(mean(gaps), 2)} / ${f(Math.max(...gaps), 2)}` : '-'}`.padEnd(30) +
        `${f(Math.min(...ld), 2)} / ${f(mean(ld), 2)}`.padEnd(21) +
        f(sp),
    );
  }
  // Per phone.
  const perPhone = tr.rects.map(() => 0);
  for (const x of list) perPhone[phoneOf(tr, x.o.x)]!++;
  console.log(`obstacles per phone: ${perPhone.map((n, i) => `phone ${i + 1}: ${n}`).join(', ')}`);
  // Phone transitions (rhythm).
  const steps = new Map<number, number>();
  for (let i = 1; i < list.length; i++) {
    const dPh = (phoneOf(tr, list[i]!.o.x) - phoneOf(tr, list[i - 1]!.o.x) + tr.rects.length) % tr.rects.length;
    steps.set(dPh, (steps.get(dPh) ?? 0) + 1);
  }
  console.log(`phone step to the next obstacle (mod ${tr.rects.length}): ${[...steps.entries()].sort((p, q) => p[0] - q[0]).map(([k, n]) => `+${k}: ${n}`).join(', ')}`);
  // Kinds by unlock segment.
  const startX = runStartX(tr);
  const segs: [string, number, number][] = [
    ['tier 1', 0, UNLOCK_TIER2_MM],
    ['tier 2', UNLOCK_TIER2_MM, UNLOCK_TIER3_MM],
    ['tier 3', UNLOCK_TIER3_MM, Infinity],
  ];
  for (const [label2, lo, hi] of segs) {
    const inSeg = list.filter((x) => x.o.x - startX >= lo && x.o.x - startX < hi);
    if (!inSeg.length) continue;
    const kinds = OBSTACLE_KINDS.filter((k) => OBSTACLES[k].unlockMm <= lo);
    const count = new Map<ObstacleKind, number>();
    for (const x of inSeg) count.set(x.o.kind, (count.get(x.o.kind) ?? 0) + 1);
    const fair = inSeg.length / kinds.length;
    const worst = Math.max(...kinds.map((k) => (count.get(k) ?? 0) / fair));
    console.log(
      `kinds ${label2} (${inSeg.length}, fair share ${f(fair)}; max ${f(worst, 2)}x): ` +
        kinds.map((k) => `${k} ${count.get(k) ?? 0}`).join(', '),
    );
  }
  const firstOver = list.find((x) => !OBSTACLES[x.o.kind].ground);
  const pairs = list.filter((x) => x.o.id % 2 === 0).length;
  const gapsS = list.slice(1).map((x, i) => (x.l - list[i]!.l) / TICK_HZ);
  const calm = gapsS.filter((g, i) => g > 2.2 && i > 3).length;
  console.log(
    `first overhead obstacle at ${firstOver ? s60(firstOver.l) : '-'} s; pairs (overhead halves): ${pairs}; gaps > 2.2 s: ${calm}`,
  );
}

const t0 = performance.now();
const main = analyseRun(buildTrack(slots([70, 70, 70, 70]), { gapMm: 8 }), 7, MIN5 + 400);
report(main, '4 x 70 mm, gap 8, seed 7');

// First 30 obstacles.
console.log('\n== First 30 obstacles (4 x 70 mm, gap 8, seed 7) ==');
console.log(' id  kind        t(s)   wrapped x  phone  gap-to-prev(mm)  lead(s)');
{
  let prevX1: number | null = null;
  for (const x of main.list.slice(0, 30)) {
    const hb = obstacleHitbox(x.o, main.track);
    const w = wrapX(main.track, x.o.x);
    console.log(
      `${String(x.o.id).padStart(3)}  ${x.o.kind.padEnd(10)} ${s60(x.l).padStart(6)}   ${f(w).padStart(7)}     ${phoneOf(main.track, x.o.x) + 1}     ` +
        `${(prevX1 === null ? '-' : f(hb.x0 - prevX1)).padStart(8)}        ${s60(x.l - x.hs)}`,
    );
    prevX1 = hb.x1;
  }
}

for (const [w, g] of layouts.slice(1)) {
  report(analyseRun(buildTrack(slots(w), { gapMm: g }), 3, MIN5 + 400), `${name(w, g)}, seed 3`);
}

// Bots.
console.log('\n== Bots, 5 minutes each (earliest / latest / random delay within the reaction time) ==');
for (const [w, g] of layouts) {
  for (const seed of [1, 2]) {
    const a = analyseRun(buildTrack(slots(w), { gapMm: g }), seed, MIN5 + 400);
    const res = (['earliest', 'latest', 'random'] as const).map((m) => {
      const r = playBot(a, seed, m, seed * 31 + 1);
      return `${m} ${r.state.phase === 'over' ? `CRASH at ${s60(r.state.tick - COUNTDOWN_TICKS)} s` : `ok ${scoreMetres(r.state.distance)} m`}`;
    });
    console.log(`${name(w, g).padEnd(22)} seed ${seed}: ${a.list.length} obstacles; ${res.join('; ')}`);
  }
}
console.log(`\nlab time ${f((performance.now() - t0) / 1000)} s`);
