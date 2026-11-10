# Bumper Bash: net client notes for the UI

For the game-engineer building the Bumper Bash screens (task 6). Code: `apps/client/src/net/contract.ts`, `net-client.ts`, `bash-interpolation.ts`. Wire schemas: `packages/protocol/src/bash-messages.ts`. Design: decision 0009. Sim contract: `packages/bash-sim/src/types.ts`.

## Rooms
- Create: `net.createRoom(name, 'bumper-bash')`. Join: `net.joinRoom(code, name)` as before. The room's game is `view.room.gameId` (`'slime-volley' | 'ghost-chase' | 'bumper-bash'`) and never changes. Route the lobby, arrange and game screens by it, so a join by code or link lands in Bumper Bash.
- Lobby, ready, start, `confirmPlaced`, `voteRematch`, `backToLobby`, `leaveRoom` and the room phases (`lobby → arranging → playing → results`) work as in the other games.
- Free-for-all: every player has `team: 0`. Slots follow join order (left to right). Avatars are pip, splash, jam, zest in join order, as in Ghost Chase. `setTeam` is rejected (`teams_auto`). Start needs the host, 2 to 4 players, all connected, all ready, all with a device.
- The arena arrives with `arranging`: `view.arena` (also `net.bash.arena()`). In a Bumper Bash room `view.court` and `view.track` stay null. Read it as `view.arena ?? null`.

## Seat → car colour
The colour depends only on the seat: `carColourForSlot(slot)` from `@mobop/protocol`.

| `slot` | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| colour | `red` | `blue` | `green` | `orange` |

- In the lobby, use `room.players[i].slot` (from `room:state`). `room:state` has no colour field, and its wire format is unchanged.
- During a match, use `car.colour` from the frame. The server builds the match with exactly `carColourForSlot(i)` for `arena.rects[i]`, so `cars[i].slot === i` and the two always agree.
- In the lobby, seats close up after a leave: if seat 1 leaves, seat 2 moves to slot 1 and turns blue. Colours are fixed from `start` until the room returns to the lobby, including rematches and reconnects.
- `BASH_CAR_COLOURS` lists the colours in seat order. The sim names the colours `red/blue/green/orange`. Map them to the approved art (coral, cyan, lime, tangerine, see the art notes) in the scene.

## `net.bash` (BashStateSource)
| Member | Meaning |
|---|---|
| `sample(nowMs)` | Interpolated `BashFrame` for `performance.now()`, about 100 ms (6 ticks) behind the server. Call it once per render frame. It returns null before the first snapshot. |
| `latest()` | Newest authoritative state with no delay. Any `ko`, `out` or `matchEnd` event received after that snapshot is already applied. Use it for the results screen (winner, ranking, KOs). Null before the first snapshot. |
| `drainEvents()` | Events whose tick the last `sample()` reached, in tick order. Each event is returned once. Call it after `sample()` every frame. |
| `arena()` | The `Arena`, or null before `bash:layout`. |
| `localPlayerId()` | This phone's player id. |
| `localSlot()` | This phone's index in `arena.rects`, which is also its car's slot and colour seat. Null before the arena arrives. |
| `drive(vx, vy)` | One swipe: the finger's average velocity in world mm/s. It is sent only while `room.phase === 'playing'` in a Bumper Bash room; otherwise it is dropped silently. NaN is dropped. Finite values are clamped to ±5000 mm/s per axis. The tick of the last `sample()` is attached as `renderTick`. |

`BashFrame` fields:
- `tick`: the fractional bash tick shown.
- `phase` (`countdown | battle | overtime | over`), `phaseTicks`, `paused`.
- `line`: the current knockout line `{ x0, y0, x1, y1, r }`, a rounded rectangle in world mm. It shrinks during overtime. Draw the rim from this, not from `arena.line`, which is only the line at the start of the match.
- `clockTicks`: battle ticks left. Show `Math.ceil(clockTicks / 60)` seconds. It is 0 in overtime and over.
- `cars`: every car in `arena.rects` order, including falling, respawning and out cars. Each car has `{ playerId, colour, slot, x, y, vx, vy, angle, spin, state, stateTicks, lives, protected, kos }`.
  - `x, y, vx, vy, spin` are interpolated.
  - `angle` is interpolated along the shortest arc, so a car never spins the long way round through ±π. The value is not wrapped; use it directly as the sprite rotation. The angle is in radians, with 0 = +x and positive = clockwise on screen (+y is down).
  - When a car's `state` differs between the two snapshots around the render tick, the car is shown exactly as in the newer one. A respawn therefore snaps to the spawn point instead of sliding across the arena, and a knockout switches to `falling` at once.
  - `lives`, `protected` and `kos` come from the older snapshot until the render tick reaches the newer one, so they never change before the matching event.
  - `protected` means spawn protection: the sim ignores knockouts and car collisions for this car. Show the spawn shield while it is true.
  - Drawing by state: `drive` normally; `falling` with the fall animation (use `stateTicks`); `respawning` and `out` are not on the floor, so hide the car or show a ghost at the spawn point.
- `winner` (player id, or null for a draw / not over) and `ranking` (player ids, 1st first, empty until over).

Past the newest snapshot the frame extrapolates driving cars by their velocity and spin for at most 3 ticks, then holds. There is no extrapolation in countdown, over or pause.

## Events and timing
`drainEvents()` releases each event when the render tick reaches its tick, so it lines up with the interpolated frame (about 100 ms after the server step).
- `countdown { secondsLeft }`, then `go` when the battle starts.
- `drive { playerId, vx, vy }`: a swipe was applied to that car. A swipe during the sim's input cooldown gets no event.
- `bump { a, b, x, y, impulse }`: two cars collided at (x, y). Scale the impact FX and haptics by `impulse` (mm/s of velocity change).
- `ko { playerId, by, x, y, livesLeft }`: a car went over the rim. `by` is the credited knocker, or null. Use it for the KO banner.
- `respawn { playerId, x, y }`, `out { playerId, place }` (final place: n = last, …, 2), `overtime { players }`.
- `matchEnd { winner, ranking }`: exactly once per match. It arrives together with one final snapshot with `phase: 'over'`, then `room:state` goes to `results`. There is no hold as in Ghost Chase, because Bumper Bash has no lag compensation.

Pause: a disconnect pauses the match (`paused` in the frames; `view.paused` carries `waitingFor` and `secondsLeft`). A reconnecting phone receives `bash:layout` and a snapshot at once.

## What reset does
Undelivered events are never carried into another match. On each of these, the net client drops the snapshots, the render tick and all undelivered events of **every** game:
- **Room back to lobby** (Back to Lobby, a player left mid-match, a held seat expired): `view.arena` is cleared too. `sample()`/`latest()` return null, `drainEvents()` returns `[]` and `localSlot()` returns null.
- **New layout** (`bash:layout`, or another game's layout).
- **A new match starts** (first start or rematch: the room phase changes to `playing`). The arena is kept. A snapshot whose tick goes backwards also drops the old match.
- **Leaving the room** or switching to another room: everything is dropped.

The scene must cope with `sample()` becoming null again, and must not keep its own copy of old events.

## Prediction and lag
- No lag compensation in v1 (decision 0009). The server applies each `input:drive` on its current tick. A car hit is decided by the server's own state.
- `renderTick` is validated on the wire (finite, ≥ 0). Compensation could be added later without a wire change.
- The local car may be predicted with the sim's own swipe rule (`driveImpulse`/`applyDrive` from `@mobop/bash-sim`) and then blended to the server car, as task 6 plans. Remote cars come only from `sample()`.
- The server's input bucket is shared by every input event: 30 per second per socket. The sim's own cooldown drops swipes sooner than that.

## Server dev settings
- `BASH_SECONDS` (5..3600) sets the match length before overtime, for e2e runs and quick tests.
- `BASH_LIVES` (1..9) sets the lives per car.
- If either is unset, the sim default applies (90 s, 2 lives).
- Slime Volley's `MATCH_SECONDS` / `POINTS_TO_WIN` do not affect Bumper Bash.
