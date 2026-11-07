# Slime Volley — Design

See the steering files `architecture.md`, `technology.md`, `gameplay-rules.md` and `visual-design.md`. This document records only the details specific to Slime Volley.

## Board geometry
- World units: mm. For each phone `i`: `rect_i = { x: Σ(w_j + gap), y: 0, w: w_i, h: h_i }`, where `gap` is a default of 8 mm and includes the bezels.
- Court height = the smallest phone's height. Taller phones letterbox the extra sky at the top.
- The floor sits at `y = courtH − 18 mm`. The net stands on the seam between the team halves. Its collision body spans the whole gap plus 4 mm into each middle phone, and it is `0.42 × courtH` tall with a round cap. Each middle phone draws half of the net on its inner edge, so the seam itself reads as the net (see `design-preview/screens/09-four-phone-board.png`).
- Bloop radius: 8 mm, which is about 45 px on a 390 px-wide, 70 mm phone.

## Simulation (`packages/sim`)
The contract is `packages/sim/src/types.ts` plus the signatures in `court.ts` and `match.ts`. Constants are in `constants.ts`.
- `buildCourt(slots, {gapMm})`, `createMatch(court, {seed})`, `step(state, intents) → {state, events}`, `setPaused(state, bool)`, `sideOf`, `rectAt`.
- Gravity: 2600 mm/s². Air drag: 0.12/s. Restitution: 0.72 against walls and the net. A floor hit ends the rally (no bounce).
- Hit impulse: `v = clamp(flickVec × k, maxV = 2100 mm/s)`, with a minimum upward component of 600 mm/s so every hit lifts Bloop. A tap gives `vy = −1500` and keeps 30% of `vx`.
- A hit is valid only if: phase is `rally`; the ball centre is over the hitter's own rect, not a gap; the touch start is within 1.6 R of the ball's position at `renderTick`, clamped to the last 9 ticks of history; and the player's cooldown has passed.
- Touch counting: a hit by the team that does not own the current possession resets the count to 1 for the hitter's team. Crossing the net resets the possession (`team = null`). A 4th touch by the same team is a fault, and the point goes to the other team.
- Continuous collision: the circle sweeps against the net capsule (a vertical segment from `netTopY` to `floorY` with radius `netHalfWidth`), so Bloop cannot tunnel through the net. The outer court edges are walls. The sky has no ceiling.
- Clock: it counts down only during `rally`. At 0, if the scores differ the match ends immediately; if they are tied, `goldenPoint` turns on and the next point wins.
- Serve: Bloop is parked at rest above the middle of the serving team's half, at `y = SERVE_HEIGHT_FRACTION × height`, and drops when the rally starts. The team that lost the last point serves.
- Mood: `shocked` when falling faster than 1200 mm/s within 45 mm of the floor, `angry` for 0.5 s after a power hit (1700 mm/s or more), `excited` during the point pause for the scoring side, `sad` during the point pause right after a floor hit, `mischievous` while waiting to serve, otherwise `happy`.

## Protocol (`packages/protocol`, Socket.IO event names)
All payloads are validated with zod on both ends. Invalid payloads are dropped and logged.

Client → server:
| Event | Payload | Notes |
|---|---|---|
| `room:create` | `{ name }` | ack `{ ok, code, seatToken, playerId }` |
| `room:join` | `{ code, name, seatToken? }` | ack `{ ok, seatToken, playerId } \| { ok:false, error:'not_found'\|'full'\|'in_game' }`. Using a seatToken reclaims the held seat. |
| `room:leave` | `{}` | |
| `player:device` | `{ widthMm, heightMm, pxPerMm }` | Physical screen size, sent on join and on resize |
| `player:ready` | `{ ready }` | |
| `player:team` | `{ team }` | Optional manual team switch in the lobby |
| `game:start` | `{}` | Host only. Needs ≥2 players, all ready, and both teams non-empty |
| `game:placed` | `{}` | The player confirmed their phone position (arrange screen). The match starts when everyone has. |
| `input:flick` | `{ touchX, touchY, vx, vy, renderTick }` | World mm and mm/s |
| `input:tap` | `{ touchX, touchY, renderTick }` | |
| `game:rematch` | `{}` | Rematch vote. Starts when all connected players have voted. |
| `game:lobby` | `{}` | Back to Lobby, allowed during `results` or `arranging`. Sends the whole room to `lobby` and clears ready flags. Seats are kept. |
| `clock:ping` | `{ t0 }` | ack `{ t0, serverTime, tick }` for clock sync |

Server → client:
| Event | Payload |
|---|---|
| `room:state` | `{ code, phase: 'lobby'\|'arranging'\|'playing'\|'results', hostId, players: [{ id, name, team, ready, connected, placed, slot, avatar, device? }], rematchVotes: string[] }` |
| `game:layout` | `{ court: Court }`, sent when arranging starts |
| `game:snap` | `{ tick, serverTime, phase, phaseTicks, paused, ball, score, serving, touches, clockTicks, goldenPoint, winner, mood }` at 30 Hz |
| `game:events` | `{ tick, events: SimEvent[] }`, sent the same tick they happen |
| `game:paused` | `{ paused, waitingFor: string[], secondsLeft }` |
| `error` | `{ code, message }` |

Avatars are assigned in join order: pip, splash, jam, zest. The host is Bloop-agnostic, and Bloop is always the ball. Teams auto-balance on join (alternating coral, cyan). Slots are left-to-right with coral first.

## Client
- React routes: `/` menu, `/room/:code` lobby, `/arrange`, `/play` game canvas, `/results`.
- The menu has one primary action, PLAY. It opens a bottom sheet with CREATE ROOM, and JOIN ROOM with a 4-tile code entry and a QR scan button (screens 01 and 02).
- Phaser `CourtScene` sets its camera to `rect_i`. It interpolates snapshots with a 100 ms buffer and maps `SimEvent`s to FX.
- Bloop animation: the expression comes from state, and squash and stretch are driven procedurally by velocity and contact events. The sprite atlas supplies faces and key poses.

## Orientation decision
Portrait, phones side by side. Rationale is in `docs/decisions/0002-orientation.md`.

## Testing strategy
- Unit tests for each rule. Property tests: the score is monotonic, Bloop never passes through the net, the sim is deterministic for the same seed and inputs, and the touch count is ≤ 3 when Bloop crosses the net.
- Playwright: 4 contexts × 390×844. Join, ready, play a scripted rally through a debug intent hook, and take a screenshot of each phone.
