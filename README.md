# MOBOP · Slime Volley

A multiplayer party arcade where phones placed side by side become one game board. The first game is Slime Volley: 2–4 players, two teams, and Bloop the slime as the ball, flying from phone to phone.

## Quick start (LAN party)
```
npm install
npm run build -w @mobop/client
npx tsx apps/server/src/main.ts      # prints MOBOP server: http://<ip>:3001
```
Open the printed address on each phone, or install the APK from `dist/apk/` (see `docs/android.md`). One phone taps PLAY → CREATE ROOM, and the others scan the QR code or type the 4-letter code.

Practice on one phone, no server needed: `/?practice=1`.

## Develop
```
npm run dev:server      # :3001
npm run dev:client      # :5173 (also on the LAN)
npm test                # all unit and integration tests (Vitest)
npm run typecheck
npx playwright test     # e2e with 2–4 simulated phones (builds its own client and server)
npm run forge           # regenerate the art in design-preview/
```

## Layout
| Path | What |
|---|---|
| `packages/sim` | Deterministic simulation (pure TypeScript, mm units, 60 Hz) |
| `packages/protocol` | zod schemas for every Socket.IO message |
| `apps/server` | Authoritative room server. It also serves the web client. |
| `apps/client` | React screens, Phaser court, net client, Capacitor Android project |
| `tools/asset-forge` | Code that generates all art |
| `design-preview/` | Approved visual direction v1 (source of the production assets) |
| `tests/e2e` | Playwright multi-phone tests |
| `docs/` | Decisions, QA reports, Android notes, Figma status |
| `.kiro/` | Steering, specialist agents, the Slime Volley spec |
