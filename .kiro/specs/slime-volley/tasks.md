# Slime Volley — Tasks

## M1 Visual identity (current)
- [x] 1. Project init: steering, agents, spec, decision records
- [ ] 2. Visual identity and asset pack (creative-director)
  - [x] 2.1 Asset pipeline `tools/asset-forge` (SVG → PNG via resvg, fonts outlined)
  - [x] 2.2 Bloop rig, expressions, views, poses, sprite sheets
  - [x] 2.3 Branding: wordmark, app icon, Slime Volley logo, game icon, palette, type
  - [x] 2.4 Game art: court, net, backgrounds, FX
  - [x] 2.5 UI components and five screen designs at 390×844
  - [x] 2.6 Contact sheet and previews
  - [ ] 2.7 Figma file (blocked: the user must sign in to the Figma MCP server; see docs/figma.md)
- [x] 3. **USER APPROVAL OF M1** (approved 2026-11-07, visual direction v1 at commit 8b7ab45)

## M2 Simulation (game-engineer)
- [ ] 4. Scaffold the npm workspaces monorepo, TS config, Vitest
- [ ] 5. `packages/sim`: physics, net capsule, rules, events
  - [ ] 5.1 Unit tests for each rule in gameplay-rules.md
  - [ ] 5.2 fast-check property tests (determinism, no tunnelling, monotonic score)

## M3 Networking (multiplayer-engineer)
- [ ] 6. `packages/protocol` schemas and round-trip tests
- [ ] 7. `apps/server` rooms, seat tokens, 60 Hz loop, 30 Hz snapshots
- [ ] 8. `apps/client/src/net` NetClient, clock sync, interpolation, reconnection
- [ ] 9. Multi-client integration test

## M4 Client (game-engineer)
- [ ] 10. Move approved assets to `apps/client/src/assets` and write the manifest (creative-director)
- [ ] 11. React screens: menu, lobby, results
- [ ] 12. Phaser CourtScene: per-phone camera, Bloop rendering, input, FX
- [ ] 13. Phone arrangement screen with alignment stripes

## M5 QA and release
- [ ] 14. Playwright 2/3/4-phone e2e and screenshot review (qa-engineer)
- [ ] 15. Capacitor Android project and debug APK build
- [ ] 16. Device test on 4 real phones and tuning pass
