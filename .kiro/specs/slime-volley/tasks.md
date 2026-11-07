# Slime Volley — Tasks

## M1 Visual identity
- [x] 1. Project init: steering, agents, spec, decision records
- [x] 2. Visual identity and asset pack (creative-director)
  - [x] 2.1 Asset pipeline `tools/asset-forge` (SVG → PNG via resvg, fonts outlined)
  - [x] 2.2 Bloop rig, expressions, views, poses, sprite sheets
  - [x] 2.3 Branding: wordmark, app icon, Slime Volley logo, game icon, palette, type
  - [x] 2.4 Game art: court, net, backgrounds, FX
  - [x] 2.5 UI components and screen designs at 390×844
  - [x] 2.6 Contact sheet and previews
  - [ ] 2.7 Figma file (blocked: the user must sign in to the Figma MCP server; see docs/figma.md)
- [x] 3. **USER APPROVAL OF M1** (approved 2026-11-07, visual direction v1 at commit 8b7ab45)

## M2 Simulation (game-engineer)
- [x] 4. Scaffold the npm workspaces monorepo, TS config, Vitest
- [x] 5. `packages/sim`: physics, net capsule, rules, events (physics scaled to the phone court, decision 0004)
  - [x] 5.1 Unit tests for each rule in gameplay-rules.md
  - [x] 5.2 fast-check property tests (determinism, purity, no tunnelling, monotonic score, ≤40% phone width per frame)

## M3 Networking (multiplayer-engineer)
- [x] 6. `packages/protocol` schemas and round-trip tests
- [x] 7. `apps/server` rooms, seat tokens, 60 Hz loop, 30 Hz snapshots, serves the built web client on the LAN
- [x] 8. `apps/client/src/net` NetClient, clock sync, interpolation, reconnection, session restore, runtime server URL
- [x] 9. Multi-client integration test

## M4 Client (game-engineer)
- [x] 10. Move approved assets to `apps/client/src/assets` and write the manifest (creative-director)
- [x] 11. React screens: menu, play sheet, lobby, settings, results
- [x] 12. Phaser CourtScene: per-phone camera, Bloop rendering, input, FX, top-edge marker
- [x] 13. Phone arrangement screen with alignment stripes

## M5 QA and release
- [x] 14. Playwright 2/3/4-phone e2e and screenshot review (qa-engineer). Final run: 46 passed. Report: docs/qa/2026-11-07-report.md
- [x] 15. Capacitor Android project and debug APK build (`dist/apk/mobop-slime-volley-debug.apk`)
- [ ] 16. Device test on 4 real phones and tuning pass (needs the user's phones; see docs/android.md)

## Follow-ups (not started)
- [ ] 17. Native QR scanning and `mobop://` deep links (needs a Capacitor barcode/app plugin; decision record first)
- [ ] 18. Sound effects and music (no audio assets exist yet; needs new art/audio approval)
- [ ] 19. Release signing and a store build (release keystore, versioning, ProGuard)
- [ ] 20. Art proposals for parts built without approved assets: menu poses, cheering friend on the point screen, results backgrounds, disabled-button tokens, settings/name/how-to sheet layouts
