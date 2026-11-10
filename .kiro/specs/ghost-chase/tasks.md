# Ghost Chase + arcade home: tasks

Design: `docs/decisions/0008-arcade-and-ghost-chase.md`. Requirements: `requirements.md`.

## Phase 1–3: audit and art
- [x] 1. Audit the codebase: navigation, rooms, protocol, sim coupling, assets and e2e flow (decision 0008, "Context")
- [x] 2. Ghost Chase art proposal in `design-preview/ghost-chase/`: ghost, 8 animations, 10 obstacles, environment, seam and loop markers, icon, cards, HUD, countdown, game over, arcade home mock, 4-phone concept, contact sheet (creative-director)
- [x] 3. **User approval of the art** (gate): approved 2026-11-07; promoted to `apps/client/src/assets/ghost-chase/` (41 files + manifest.ts). Defaults taken for the open questions: ghost 11 mm, dusk purple palette, relay control (only the phone with the ghost controls).

## Phase 4–7: build (after task 3; tasks 4–7 do not use art and may start once the user agrees to the design)
- [x] 4. `packages/chase-sim`: track loop, ghost physics, jump and slide, generator with the clearability check, relay control, crash, distance; unit and property tests (game-engineer)
- [x] 5. Protocol: `GameId`, `gameId` on `room:create` and `RoomState`, `chase:*` and `input:jump`/`input:slide` schemas; Slime Volley schemas unchanged (multiplayer-engineer)
- [x] 6. Server: `GameDriver` interface, `slimeVolleyDriver` (refactor, no behaviour change) and `ghostChaseDriver` (multiplayer-engineer)
- [x] 7. Net client: per-game source, chase interpolation, drop pending events on reset (task 34 of slime-volley) (multiplayer-engineer)
- [x] 8. Client game registry and arcade home screen; per-game play sheet, lobby and arrange copy; Back to Arcade; deep links into the right game (game-engineer)
- [x] 9. Ghost Chase Phaser scene and HUD: tiling track, parallax, obstacles, ghost animations, active and next-up indicators, seam and loop markers, local jump/slide prediction, game over screen, solo practice (`?practice=chase`) (game-engineer)
- [x] 10. e2e: helpers with a `game` option; Ghost Chase specs on 2, 3 and 4 phones; navigation and leak specs; screenshots (qa-engineer)
- [x] 11. Full unit and e2e run, visual review, fixes
- [ ] 12. Debug APK (done: dist/apk/mobop-debug.apk) and LAN server restarted (done); real-device test by the user (open)
