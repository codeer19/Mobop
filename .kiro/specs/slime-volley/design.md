# Slime Volley — Design

See the steering files `architecture.md`, `technology.md`, `gameplay-rules.md` and `visual-design.md`. This document records only the details specific to Slime Volley.

## Board geometry
- World units: mm. For each phone `i`: `rect_i = { x: Σ(w_j + gap), y: 0, w: w_i, h: h_i }`, where `gap` is a default of 8 mm and includes the bezels.
- Court height = the smallest phone's height. Taller phones letterbox the extra sky at the top.
- The floor sits at `y = courtH − 18 mm`. The net is on the seam between the team halves: 6 mm wide, `0.42 × courtH` tall, with a ball-sized round cap.
- Bloop radius: 11 mm, which is about 40 px on a 390 px-wide phone.

## Simulation (`packages/sim`)
```ts
interface SimState { tick: number; rng: number; phase: Phase; ball: Ball; touches: { team: Team; count: number };
  score: [number, number]; clockMs: number; lastHit?: { player: string; tick: number }; }
step(state, inputs: Intent[], dt = 1/60): { state; events: SimEvent[] }
```
- Gravity: 2600 mm/s². Air drag: 0.12/s. Restitution: 0.72 against walls and the net. A floor hit ends the rally (no bounce).
- Hit impulse: `v = clamp(flickVec × k, maxV = 2100 mm/s)`, with a minimum upward component of 600 mm/s so every hit lifts Bloop.
- Continuous collision: the circle sweeps against the net capsule, so Bloop cannot tunnel through the net.
- Events (`hit`, `wall`, `net`, `cross`, `point`, `fault`, `matchEnd`) drive FX and sounds on clients.

## Protocol (`packages/protocol`)
- Client → server: `join{code,name,seatToken?}`, `layout{widthMm,heightMm,pxPerMm}`, `ready{bool}`, `start`, `flick{dx,dy,renderTick}`, `tap{renderTick}`, `rematch`.
- Server → client: `room{players,hostId,phase}`, `boardLayout{rects}`, `snap{tick,ball,score,clockMs,touches}` at 30 Hz, `event{...}`, `error{code}`.

## Client
- React routes: `/` menu, `/room/:code` lobby, `/play` game canvas, `/results`.
- Phaser `CourtScene` sets its camera to `rect_i`. It interpolates snapshots with a 100 ms buffer and maps `SimEvent`s to FX.
- Bloop animation: the expression comes from state, and squash and stretch are driven procedurally by velocity and contact events. The sprite atlas supplies faces and key poses.

## Orientation decision
Portrait, phones side by side. Rationale is in `docs/decisions/0002-orientation.md`.

## Testing strategy
- Unit tests for each rule. Property tests: the score is monotonic, Bloop never passes through the net, the sim is deterministic for the same seed and inputs, and the touch count is ≤ 3 when Bloop crosses the net.
- Playwright: 4 contexts × 390×844. Join, ready, play a scripted rally through a debug intent hook, and take a screenshot of each phone.
