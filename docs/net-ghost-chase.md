# Ghost Chase: net client notes for the UI

For the game-engineer building the Ghost Chase screen (tasks 8 and 9). Code: `apps/client/src/net/contract.ts`, `net-client.ts`, `chase-interpolation.ts`. Wire schemas: `packages/protocol/src/chase-messages.ts`. Design: decision 0008.

## Rooms
- Create: `net.createRoom(name, 'ghost-chase')`. Without the second argument the room is Slime Volley, so existing calls are unchanged. An unknown id rejects with `JoinError('invalid')`.
- Join: `net.joinRoom(code, name)` as before. The room's game is `view.room.gameId` (`'slime-volley' | 'ghost-chase'`) and never changes. Route the lobby, arrange and game screens by it, so a join by code or link lands in the right game.
- The lobby, ready, start, `confirmPlaced`, `voteRematch`, `backToLobby` and `leaveRoom` calls and the room phases (`lobby → arranging → playing → results`) are the same as in Slime Volley.
- In a chase room every player has `team: 0`. Slots follow join order (left to right), and avatars are pip, splash, jam, zest in join order. `setTeam` is rejected (`teams_auto`). Start needs 2 to 4 players, all ready, all with a device. There is no team rule.
- The track arrives with `arranging`: `view.track` (also `net.chase.track()`). In a chase room `view.court` stays null. Read the track as `view.track ?? null`.

## `net.chase` (ChaseStateSource)
| Member | Meaning |
|---|---|
| `sample(nowMs)` | Interpolated `ChaseFrame` for `performance.now()`, about 100 ms (6 ticks) behind the server. Call once per render frame. Null before the first snapshot. |
| `latest()` | Newest authoritative state without the delay, with a later `crash`/`runEnd` event already applied. Use it for the game-over screen. Null before the first snapshot. |
| `drainEvents()` | Events whose tick the last `sample()` reached, in tick order. Each event is returned once. Call it after `sample()` every frame. |
| `track()` | The `Track`, or null before `chase:layout`. |
| `localPlayerId()` | This phone's player id. |
| `localSlot()` | This phone's index in `track.rects`, or null. |
| `jump()` / `slide()` | Tap / swipe down. Sent only while `room.phase === 'playing'` in a Ghost Chase room, otherwise dropped silently. The server ignores them unless this phone is in control (relay, 150 ms grace after a handoff). |

`ChaseFrame` fields:
- `tick`: the fractional chase tick shown.
- `phase` (`countdown | run | over`), `phaseTicks`, `paused`.
- `ghost`: `{ x, y, vy, onGround, state: run|jump|slide|crash, stateTicks, fastFall }`. `x` is **unwrapped**: it grows without limit and is continuous across the loop seam. Draw at `wrapX(track, ghost.x)` from `@mobop/chase-sim`. `x`, `y` and `vy` are interpolated; the other ghost fields come from the older snapshot.
- `speed` (mm/s) and `distance` (mm), interpolated. Score shown = `scoreMetres(distance)`.
- `obstacles`: `{ id, kind, x }` with unwrapped, fixed x, from 40 mm behind the ghost to the generated end, at most 64. Draw each at `wrapX(track, o.x)`.
- `activeSlot`: the phone in control. `graceSlot`: the previous phone while its lag grace lasts, else null.
- `crashedInto`: obstacle id that ended the run, or null.
- `best`: the best finished distance in this room (mm). Kept across rematches, reset to 0 when the room returns to the lobby.

## Events and timing
Events come from the server sim. `drainEvents()` releases them when the render tick reaches their tick, so they line up with the interpolated frame (about 100 ms after the server step).
- `countdown { secondsLeft }`, then `go` when the run starts.
- `jump { x }`, `slide { x }`, `land { x }`: authoritative ghost actions. If you predict the local jump/slide (task 9), use these to confirm or correct it.
- `handoff { from, to }`: control passed between slots. Use it for the active and next-up indicators.
- `crash { x, obstacleId, kind, slot }`, then `runEnd { distance }` on the same tick. The room then goes to `results`, and one final snapshot with `phase: 'over'` follows.

Pause: a disconnect sets `paused` in the frames, and `view.paused` (`game:paused`) carries `waitingFor` and `secondsLeft`, as in Slime Volley. A reconnecting phone receives `chase:layout` and a snapshot at once.

## What reset does
Undelivered events are never carried into another run. On each of these, the net client drops snapshots, the render tick and all undelivered events of **both** games:
- **Room back to lobby** (Back to Lobby, a player left mid-run, a held seat expired): also clears `view.track`/`view.court`. `sample()`/`latest()` return null and `drainEvents()` returns `[]`.
- **New layout** (`chase:layout` or `game:layout`): the run state goes too, and the new layout is set.
- **A new run starts** (first start or rematch, room phase changes to `playing`): the layout is kept. A snapshot whose tick goes backwards also drops the old run.
- **Leaving the room** or switching to another room: everything goes.

The scene must therefore cope with `sample()` turning null again, and must not keep its own copy of old events. This also closes Slime Volley task 34 (stale events after a rematch).
