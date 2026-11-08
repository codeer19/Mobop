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

## M6 v2 gameplay correction (user, 2026-11-07; decision 0006)
- [x] 21. Audit v1 against the corrected concept (docs/decisions/0006)
- [x] 22. Sim v2: slime players, separate volleyball, swipe dash + swing hit, power, ball-only scoring, first to 5
- [x] 23. Protocol/server v2: players[] and ballAngle in snapshots, auto teams 1v1 / 1v2 / 2v2, avatars by team
- [x] 24. Net client v2: slime interpolation, ball angle, latest()
- [x] 25. Volleyball art, slime movement sheets, team bases (design-preview/v2; user review PENDING)
- [x] 26. Client v2: ball and slime rendering, local slime prediction, swipe input, SFX, HUD, lobby format diagram, practice bot
- [x] 27. Fixes found by e2e: slimes could fly with repeated up-swipes; the hitter's body bumped weak hits off course
- [x] 28. e2e acceptance suite with separate browser contexts (tests/e2e/11–13); last full run 56/58, see docs/qa/2026-11-07-v2-report.md
- [ ] 29. Device test on real phones (2, 3, 4) and feel tuning (task 16)

## M7 v2.1 slime movement overhaul (user, 2026-11-07; decision 0007)
- [x] 30. Sim v2.1: swipe impulses added to momentum, no tap hop, friction glide, air steer/dive/one boost, team-side movement with a full-height net wall, PLAYER_RADIUS_MM 8
- [x] 31. Client v2.1: swipe-only gesture (>= 4 mm), prediction with the sim's applySwipe/slimeSubstep, squash/stretch, edge marker when the slime is on a teammate's phone, practice bot
- [x] 32. e2e v2.1: planner bot (support/bot-brain.ts), cross-device analysis fix, spec 14 (T6 net wall, T7 teammate phone, T12 tap = 0 mm and phone agreement); see docs/qa/2026-11-07-v21-report.md
- [x] 33. Fix BUG-1: stale HUD score after a rematch (hud-logic.ts)
- [ ] 34. Net: drop pending timed events in interp.reset() on a new match (multiplayer-engineer request); extrapolate slimes like the ball when a snapshot is late

## Follow-ups (not started)
- [ ] 17. Native QR scanning and `mobop://` deep links (needs a Capacitor barcode/app plugin; decision record first)
- [ ] 18. Sound effects and music (no audio assets exist yet; needs new art/audio approval)
- [ ] 19. Release signing and a store build (release keystore, versioning, ProGuard)
- [ ] 20. Art proposals for parts built without approved assets: menu poses, cheering friend on the point screen, results backgrounds, disabled-button tokens, settings/name/how-to sheet layouts
