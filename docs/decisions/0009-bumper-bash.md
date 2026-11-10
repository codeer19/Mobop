# 0009: Bumper Bash (game 3)

Date: 2026-11-07. Status: proposed (user brief "GAME 3: BUMPER BASH"). Implementation starts after the user approves the art.

## Audit: what already exists and is reused
- **Arcade registry** (`apps/client/src/games/registry.ts`): a game is one `GameDefinition` entry with its own Lobby, Arrange and Play screens. The coming-soon card stays after Bumper Bash.
- **Rooms, QR/link joining, seats, reconnect, host migration, ready/placed/rematch voting**: game-agnostic in `apps/server/src/room.ts`.
- **Server `GameDriver` interface** (`apps/server/src/game-driver.ts`): `slimeVolleyDriver` and `ghostChaseDriver` already plug in. Bumper Bash adds `bumperBashDriver`. Lag compensation is optional per driver.
- **Protocol pattern from Ghost Chase**: `GameId` enum plus per-game messages (`chase:*`). Bumper Bash adds `'bumper-bash'` and `bash:*`. The other games' wire formats do not change.
- **World in mm, one camera per phone**: `CourtRect`/`TrackRect` style rects; each phone shows its rect of one shared world.
- **Device arrangement**: phones lie in **one row, portrait, left to right**, each reporting its physical size. There is no grid arrangement today.
- **Phaser mount and cleanup** (`phaser-mount.ts`, including the zero-size resize fix), swipe recognition in mm (`gesture.ts`), interpolation pattern, debug hook pattern, haptics, SFX.
- **Physics engine**: there is none. Slime Volley and Ghost Chase use small deterministic hand-written sims. Bumper Bash does the same: a car is a disc, so impulse-based circle physics is exact, cheap and deterministic. No dependency is added.

## Decisions
1. **Arena layout: the existing row.** The arena is the combined rectangle of all phones in their row, gaps included:

   | Phones | Arena (70 × 150 mm phones, 8 mm gaps) |
   |---|---|
   | 2 | about 148 × 150 mm |
   | 3 | about 226 × 150 mm |
   | 4 | about 304 × 150 mm |

   The arena shape is a **rounded rectangle** inset from the outer edge of the combined area; its boundary is the knockout line. Phone edges and the gaps between phones are open floor. A 2 × 2 grid (as in the brief's example) needs a new arrangement flow and is left as an option after the phone test.
2. **New package `packages/bash-sim`**, deterministic and pure like the other sims.
   - **Car:** a disc, the same radius and mass for every car. Colours are cosmetic only.
   - **Swipe = impulse** added to velocity in the swipe direction, scaled by swipe speed (the same "whole swipe, average finger speed" gesture as Slime Volley v2.2), with a short cooldown.
   - **Friction** (linear plus constant) slows a car to a stop; there is a speed cap.
   - **Facing:** the car turns smoothly toward its velocity, so the drawn rotation always comes from the sim.
   - **Collisions:** circle–circle impulse with restitution, using relative velocity along the contact normal, plus a small tangential spin kick so glancing hits spin the car. Overlap is resolved by pushing both cars apart along the normal, so cars never stick.
   - **Knockout:** a car whose centre leaves the arena line starts falling (no collisions while falling), loses a life, then respawns at the safest spot with 1.5 s of spawn protection. Two lives; the second knockout eliminates the player, who is removed from the simulation.
   - **Credit:** the last car to hit a car within 3 s gets the knockout.
   - **Match:** 90 s. The last player with lives wins. At time-out, most lives wins; a tie goes to sudden-death overtime among the tied players, during which the arena shrinks slowly.
3. **Server:** `bumperBashDriver`, 60 Hz step, 30 Hz snapshots, swipe input `input:drive {vx, vy, renderTick}` with the player id from the socket binding. Free-for-all for 2–4 players, no teams, a unique car colour per seat in join order (red, blue, green, orange).
4. **Client:** the local car is predicted with the sim's own swipe rule and blended to the server; remote cars are interpolated. Impact effects scale with the collision impulse the sim reports.
5. **Arcade card:** "BUMPER BASH — Crash into your friends. Don't get knocked out."

## Open questions for the user
- Row arena (reuses the existing arrangement) or a 2 × 2 grid (new arrangement flow)?
- Lag compensation for collisions is not planned in v1 (a car hit is decided by the server's own state; prediction covers the local car). It can follow if the phone test shows unfair hits.
