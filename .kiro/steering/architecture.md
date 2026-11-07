---
inclusion: always
---

# Architecture

## One world, many cameras
- The game world is measured in **millimetres**. Each phone is a camera onto its own rectangle of that world.
- The space between screens (bezels and the physical gap) is real world space, and simulation continues there. Bloop flies "under" the bezel and comes out on the next screen at the correct height and speed.
- Each device reports its viewport in CSS pixels and its physical width in mm. Physical width comes from a Capacitor native call (`DisplayMetrics.xdpi`) or, on web, from a one-time calibration slider. The layout engine places devices left to right in lobby order: `x_i = Σ(width_j + gap)` for every j < i.

## Authority
```
phones (Phaser renderers)  ── input ──▶  server room (packages/sim @ 60 Hz)
           ▲                                   │
           └──────── snapshots @ 30 Hz ────────┘
```
- The server owns the simulation, scores, the timer and rule enforcement.
- Clients send only intents: `flick {dx, dy, t}` and `tap {t}`. Clients never send positions.
- Clients render about 100 ms in the past and interpolate between snapshots. The only local prediction is cosmetic: hit FX play instantly on touch, and the ball itself always comes from the server.
- The server time-stamps inputs. A flick is valid if Bloop was inside the player's hit zone at the client's render time, with a lag compensation cap of 150 ms.

## Layers and allowed dependencies
Arrows point from a package to the packages that depend on it.
```
packages/sim (no dependencies)  ← packages/protocol (imports sim types)  ← apps/server
packages/protocol  ← apps/client/net  ← apps/client/game (Phaser)  ← apps/client/ui (React)
packages/sim       ← apps/client/game (types, constants, buildCourt only)
```
- `packages/sim` has no runtime dependencies and cannot import Phaser, React, the DOM or Socket.IO.
- The contract for `packages/sim` is `packages/sim/src/types.ts`. Changing it requires the orchestrator.
- Phaser scenes receive state through a `GameStateSource` interface and never import socket code.
- React owns screens and routing. Phaser is mounted inside one `<GameCanvas>` component.

## Room lifecycle
`lobby → arranging (phones placed and confirmed) → countdown → rally ⇄ point → match_end → (rematch → countdown | lobby)`

- Room code: 4 uppercase letters, excluding ambiguous I, O, L. The QR code encodes `mobop://join/CODE` and a web fallback URL.
- Disconnect: the game pauses for that player's phone slice and the server holds the seat for 30 s. Reconnecting with the seat token restores the player to the same slot. After 30 s the room returns to the lobby.

## Ownership (prevents conflicting edits)
| Area | Owner agent |
|---|---|
| `.kiro/**`, `docs/**`, root configs, integration | main orchestrator |
| `design-preview/**`, `tools/asset-forge/**`, approved assets in `apps/client/src/assets/**` | creative-director |
| `packages/sim/**`, `apps/client/src/game/**`, `apps/client/src/ui/**` | game-engineer |
| `packages/protocol/**`, `apps/server/**`, `apps/client/src/net/**` | multiplayer-engineer |
| `tests/e2e/**`, QA reports in `docs/qa/**` | qa-engineer |

An agent that needs a change outside its area writes a request in its report. The orchestrator assigns the change instead of the agent editing the file itself.
