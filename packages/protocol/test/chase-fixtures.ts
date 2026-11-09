import type { ChaseEvent, Track } from '@mobop/chase-sim';
import type { ChaseSnap } from '../src/index.js';

export const track: Track = {
  rects: [
    { playerId: 'p1', x: 0, y: 0, w: 70, h: 150 },
    { playerId: 'p2', x: 78, y: 0, w: 70, h: 150 },
  ],
  length: 156,
  height: 150,
  floorY: 132,
  gapMm: 8,
};

export const chaseSnap: ChaseSnap = {
  tick: 400,
  serverTime: 9000.25,
  phase: 'run',
  phaseTicks: 220,
  paused: false,
  ghost: { x: 512.5, y: 120, vy: -80, onGround: false, state: 'jump', stateTicks: 7, fastFall: false },
  speed: 95.5,
  distance: 512.5,
  obstacles: [
    { id: 3, kind: 'tombstone', x: 480 },
    { id: 4, kind: 'bat', x: 590 },
  ],
  activeSlot: 1,
  graceSlot: 0,
  crashedInto: null,
  best: 2048,
};

export const allChaseEvents: ChaseEvent[] = [
  { type: 'countdown', secondsLeft: 3 },
  { type: 'go' },
  { type: 'jump', x: 100 },
  { type: 'slide', x: 120.5 },
  { type: 'land', x: 130 },
  { type: 'handoff', from: 0, to: 1 },
  { type: 'crash', x: 600, obstacleId: 4, kind: 'bat', slot: 1 },
  { type: 'runEnd', distance: 600 },
];
