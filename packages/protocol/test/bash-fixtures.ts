import type { Arena, BashEvent } from '@mobop/bash-sim';
import type { BashSnap } from '../src/index.js';

export const arena: Arena = {
  rects: [
    { playerId: 'p1', x: 0, y: 0, w: 70, h: 150 },
    { playerId: 'p2', x: 78, y: 0, w: 70, h: 150 },
  ],
  width: 148,
  height: 150,
  gapMm: 8,
  line: { x0: 6, y0: 26, x1: 142, y1: 144, r: 18 },
};

export const bashSnap: BashSnap = {
  tick: 900,
  serverTime: 15000.5,
  phase: 'battle',
  phaseTicks: 720,
  paused: false,
  line: { x0: 6, y0: 26, x1: 142, y1: 144, r: 18 },
  clockTicks: 4680,
  cars: [
    {
      playerId: 'p1',
      colour: 'red',
      slot: 0,
      x: 35.5,
      y: 80,
      vx: 120,
      vy: -40.25,
      angle: -0.32,
      spin: 1.5,
      state: 'drive',
      stateTicks: 300,
      lives: 2,
      protected: false,
      kos: 1,
    },
    {
      playerId: 'p2',
      colour: 'blue',
      slot: 1,
      x: 140,
      y: 60,
      vx: 0,
      vy: 0,
      angle: 3.1,
      spin: 0,
      state: 'falling',
      stateTicks: 4,
      lives: 1,
      protected: false,
      kos: 0,
    },
  ],
  winner: null,
  ranking: [],
};

export const allBashEvents: BashEvent[] = [
  { type: 'countdown', secondsLeft: 3 },
  { type: 'go' },
  { type: 'drive', playerId: 'p1', vx: 300, vy: -120 },
  { type: 'bump', a: 'p1', b: 'p2', x: 100, y: 70, impulse: 420.5 },
  { type: 'ko', playerId: 'p2', by: 'p1', x: 143, y: 60, livesLeft: 1 },
  { type: 'ko', playerId: 'p1', by: null, x: 5, y: 60, livesLeft: 0 },
  { type: 'respawn', playerId: 'p2', x: 110, y: 85 },
  { type: 'out', playerId: 'p1', place: 2 },
  { type: 'overtime', players: ['p1', 'p2'] },
  { type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p1'] },
];
