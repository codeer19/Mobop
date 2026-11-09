# 0008: Arcade home screen, game registry and Ghost Chase architecture

Date: 2026-11-07. Status: proposed (user brief "ADD GAME 2: GHOST CHASE + MULTI-GAME ARCADE HOME SCREEN"). Implementation starts after the user approves the Ghost Chase art.

## Context (audit)
Nothing in the code knows about a game id. Slime Volley is built into:
- the sim contract (`packages/sim/src/types.ts`);
- the protocol schemas, which compile-time assert equality with the sim types;
- the server `Room`, which calls the sim and builds `GameSnap` by hand;
- the client `GameStateSource`/`RenderFrame` contract and the single Phaser `CourtScene`.

The lobby, seat hold, reconnect, host migration, ready/placed/rematch voting, `FixedStepLoop` and the transport are game-agnostic. The first screen is `MenuScreen`, which is Slime Volley branded.

## Decision
1. **Game id.** `GameId = 'slime-volley' | 'ghost-chase'` lives in `packages/protocol`.
   - `room:create` gets an optional `gameId`, default `'slime-volley'` so old clients and the e2e suite keep working.
   - `RoomState` gets `gameId`.
   - A room's game is fixed when it is created. A player who joins by code or link lands in that room's game.
2. **Slime Volley wire format is unchanged.** `game:layout`, `game:snap` and `game:events` keep their schemas and the `Mutual` asserts. Ghost Chase uses its own events: `chase:layout`, `chase:snap`, `chase:events`, `input:jump` and `input:slide`. Each has its own zod schema and is validated on both sides.
3. **New package `packages/chase-sim`**, deterministic and pure like `packages/sim`, with no dependencies. `packages/sim` is not touched.
4. **Server `GameDriver` interface**, selected by the room's `gameId`:
   ```ts
   interface GameDriver<Layout, State, Input> {
     checkStart(seats): ErrorCode | null;
     buildLayout(slots, gap): Layout;
     create(layout, seed, opts): State;
     step(state, inputs): { state; events; over: boolean };
     setPaused(state, paused): State;
     snapshot(state): unknown;
     layoutMsg / snapMsg / eventsMsg: event names;
   }
   ```
   - The current Slime Volley code moves into `slimeVolleyDriver`. That covers `snap()`, the `team_empty` check and `matchEnd`.
   - The `Room` phase machine stays as it is.
   - Team rebalancing and avatars run only for Slime Volley. Ghost Chase phones are ordered by join order and get friend avatars for the lobby list.
5. **Client game registry** `apps/client/src/games/registry.ts`. Each entry holds:
   - id, name, description, card art, player range (min 2, max 4), status (`'available' | 'coming-soon'`);
   - the screen component (Phaser scene plus HUD), a practice/local source factory, and a results component.

   The arcade home screen renders the entries in a list. A `coming-soon` entry shows no PLAY button. A third game is one new registry entry.
6. **Navigation.**
   - Flow: arcade home → card PLAY → that game's play sheet (create/join) → lobby → arrange → game → results.
   - Online screens still follow `room.phase`, and the game screen is looked up by `room.gameId`.
   - "Back to Arcade" leaves the room. As today, a leave during a match sends the others to the lobby.
   - A game's screen unmounts its Phaser game (`game.destroy(true)`) and clears its intervals, as `GameCanvas` already does. The net client clears the interpolators of both games on `room:state` lobby and when a new layout arrives.
   - Pending timed events are dropped on reset (task 34, which also fixes stale events across sessions).
7. **e2e compatibility.**
   - `?join=` and `/j/CODE` links keep opening the right game's play sheet directly.
   - The helpers `createRoom`/`startJoinByTyping` get a `game` option that clicks the card first. The default is Slime Volley, so the existing specs stay the same.

## Ghost Chase sim (proposal; numbers to tune on phones)
**World and track**
- The world is in mm, like Slime Volley.
- The track is one loop: the phone rects left to right with the normal gap between phones, plus one gap after the last phone. `trackLength = Σ(w_i) + n·gap`.
- The ghost's x grows without limit and is shown at `x mod trackLength`. When it leaves the right edge of the last phone it goes "under the bezel" and comes out on the left edge of phone 1, with the same speed, height and animation.
- Obstacles stay still in world coordinates. They never move between phones, so they cannot vanish at a seam.

**Ghost**
- 11 mm tall (art proposal).
- Hitbox while running: x −3.0…4.8 mm, y 0.4…11.7 mm. Hitbox while sliding: x −4.6…7.5 mm, y 0…6.05 mm.

**Running speed**
- Starts at 80 mm/s and rises gradually to 220 mm/s over about 3 minutes. 80 mm/s crosses a 70 mm phone in 0.9 s.

**Jump**
- Tap. Gravity 360 mm/s², take-off speed 108 mm/s: the apex is 16 mm and the airtime about 0.6 s.
- Only one jump until landing. A tap in the air is ignored.

**Slide**
- Swipe down: at least 4 mm of travel, pointing down within 35° of vertical.
- Lasts 0.6 s. Forward speed is unchanged.
- Swipe down in the air: a fast fall, then a slide on landing.
- Tap during a slide: jump, which ends the slide.

**Obstacles**
- Ground (tombstone, crate, pumpkin, tree, mushroom; 6.9–12 mm tall): jump over them.
- Overhead (branch, bat, web, beam, garland): bottom edge 8 mm above the ground, and the hang line counts as part of the hitbox. Slide under them.

**Generator** (seeded RNG in state, so every phone and the server agree)
- Places obstacles ahead of the ghost, up to about one loop ahead, and removes them once passed.
- Never places one in a gap, within 6 mm of a screen edge, or within `speed × 0.7 s` after the entry edge of a phone. That last rule gives the player taking over time to react.
- Minimum spacing is `speed × (jump airtime + reaction 0.45 s)`. The reaction part shrinks to 0.3 s over time. Every pattern is checked to be clearable by one jump or one slide at the current speed.
- New types and pairs (ground followed by overhead) unlock with distance.

**Control relay**
- The active phone is the rect under the ghost. While the ghost is in a gap, it is the phone ahead.
- Only the active phone's inputs count. The phone the ghost just left still counts for 150 ms of lag grace.
- Others see the next-up indicator.

**Score and end of run**
- Score is distance (1 m = 10 world mm), shared by everyone.
- One authoritative collision on the server ends the run: event `crash`, then results.
- The best score is kept per room for the session and per phone in `localStorage`.
- Play Again is a rematch vote by all connected players, as in Slime Volley.

**Network and prediction**
- 60 Hz step, 30 Hz snapshot: tick, phase, ghost {x, y, vy, state, stateTicks}, speed, distance, the visible obstacles {id, kind, x}, activeSlot, best.
- Events: jump, slide, land, handoff, crash.
- The active phone plays its jump or slide locally at once, with the same rules from `chase-sim`, and the server corrects it.

## Amendment (implementation, 2026-11-07)
- **Handoff rule.** It is stated on the action, not the obstacle position. Every obstacle's whole action window, from the earliest to the latest tick at which a jump or slide still clears it, must lie inside one phone's control period. The latest action must also come at least reaction(d) after that phone got control (0.45 s at the start, falling to 0.30 s). The grace window is never needed.
- **Per-track speed cap.** The original target of 80 → 220 mm/s with ≥ 0.7 s after a handoff cannot be met with real physics: a phone keeps the ghost for only (width + gap) / speed seconds. So `trackSpeedAt(track, d) = min(80 → 220 ramp, highest speed at which every phone can still hold a tombstone and a branch)`. Examples:

  | Layout | Speed |
  |---|---|
  | 4 × 70 mm, gap 8 | 80 → 106.5 mm/s |
  | 4 × 80 mm, gap 15 | 80 → 128 mm/s |
  | 55 / 80 mm, gap 0 | 58 → 78 mm/s |

  Difficulty also rises because spacing and the allowed reaction time shrink, and new kinds and pairs unlock.
- **Generator details.**
  - Random extra spacing: 0–60% of the minimum, narrowing to 0–20%.
  - Calm stretches: 8% chance, 1.2–2.5 s.
  - A random spot inside the allowed part of a phone, with a 35% → 12% chance to skip a usable phone.
  - Kinds are chosen uniformly. Overhead obstacles appear from about 26 s, and ground-then-overhead pairs from 900 m.
  - Tier 2 unlocks at 20 m and tier 3 at 60 m.
- **Lab, 4 × 70 mm, gap 8:**
  - Minimum control time before the latest action: 0.32 s; median 0.40 s.
  - Obstacles per phone: 38 / 34 / 39 / 39.
  - Perfect bots acting at the earliest tick, at the latest tick and with random delays all survive 5 minutes on every layout tested.
- **Room best.** Kept across rematches, reset when the room returns to the lobby.

## Amendment: lag compensation (2026-11-07)
- **Why.** Phones show the run about 100 ms (6 ticks) in the past.
- **Inputs carry the tick.** `input:jump`/`input:slide` carry the fractional render tick the player saw.
- **Target tick.** The server applies each input at `t = clamp(round(renderTick), now − 9, now)`. 9 ticks is the 150 ms cap from architecture.md, so a forged tick can rewind at most 150 ms.
- **Limits.** Rewinds never go into the countdown or across a pause.
- **Replay.** The server keeps the last 12 steps, inserts the intent at `t`, and re-runs `t…now−1` through the pure chase-sim `step()`. The sim decides whether that phone was in control at `t`.
- **Nothing sent is contradicted.** A replay is accepted only if every event already sent comes out again at the same tick, and any crash it causes is not older than the newest snapshot sent. Otherwise the intent applies now.
- **One crash per run.** The step that ends a run is held for 9 steps, so a late input can still undo the crash. After the hold, `crash`, `runEnd`, the final snapshot and results go out exactly once.
- **Corrections.** After a rewind the next snapshot carries `correctedFrom`. The client drops outdated snapshots and blends from the frame on screen to the corrected one.
- **Measured at RTT 100 ms:**
  - mean rewind 8.6 ticks, max 9;
  - a bot acting at the latest possible tick survived 30 s online;
  - without compensation the same bot crashed after 2–3 s.
- **Open point.** Above about 105 ms RTT, inputs get clamped. If real Wi-Fi is slower than that, raise the cap to 12 ticks (200 ms) after the phone test.

## Alternatives considered
- **Reuse `input:flick`/`input:tap` and the `game:*` events with a union schema:** fewer event names, but every Slime Volley schema and its `Mutual` asserts would change. That is a risk to the working game, so it was rejected.
- **Shared input (any phone can jump):** simpler, but it loses the relay that makes Ghost Chase about the phones. It could be a lobby option later.
- **Track as a straight line with the ghost teleporting from the last phone to the first:** this is the loop above anyway. The loop markers and the gap make the wrap read as "under the bezel".
