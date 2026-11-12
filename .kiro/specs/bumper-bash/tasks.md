# Bumper Bash: tasks

Design: `docs/decisions/0009-bumper-bash.md`. Sim contract: `packages/bash-sim/src/types.ts`.

- [x] 1. Audit (decision 0009, "Audit")
- [x] 2. Art proposal in `design-preview/bumper-bash/` (creative-director)
- [x] 3. **User approval** (2026-11-07, "approved"); promoted to `apps/client/src/assets/bumper-bash/`. Defaults taken: row layout, tangerine orange car, team colours on cars inside Bumper Bash only.
- [x] 4. `packages/bash-sim`: arena, swipe impulse, friction, facing, car–car impulse collisions with spin, knockout/respawn/lives, KO credit, clock, overtime with shrinking arena, ranking; unit and property tests (game-engineer)
- [x] 5. Protocol `'bumper-bash'` game id, `bash:*` messages and `input:drive`; server `bumperBashDriver`; client net `net.bash` source (multiplayer-engineer)
- [x] 6. Client: registry entry and card, lobby (car colour, lives, QR), arrange, Phaser arena scene with cars, FX and local prediction, HUD, KO banners, results; `?practice=bash` (game-engineer)
- [x] 7. e2e on 2, 3 and 4 phones for the user's 20 checks, plus a regression run of the other two games (qa-engineer)
- [ ] 8. APK (done: dist/apk/mobop-debug.apk) and LAN server restart (done); real-device test by the user (open)
