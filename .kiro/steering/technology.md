---
inclusion: always
---

# Technology

## Stack
| Layer | Choice | Notes |
|---|---|---|
| App shell | React 19 + TypeScript (strict) + Vite | Menus, lobby, results. |
| Game rendering | Phaser 3 | Renders only. Contains no game rules. |
| Simulation | `packages/sim`, plain TypeScript | Deterministic, no DOM, no Phaser. Runs on the server and in tests. |
| Protocol | `packages/protocol`, TypeScript + zod | Message types and runtime validation shared by client and server. |
| Networking | Socket.IO 4 (Node 22+ server) | See decision below. |
| Mobile | Capacitor → Android APK | iOS later. |
| Tests | Vitest, fast-check (property tests), Playwright (e2e, screenshots) | |
| Art pipeline | `tools/asset-forge` (Node, `@resvg/resvg-js`, `opentype.js`) | Generates SVG/PNG/sprite sheets from code. |
| Design | Figma (via Figma Power MCP once connected) | |

Repository is an npm workspaces monorepo:
```
apps/client      React + Phaser + Capacitor
apps/server      Socket.IO authoritative room server
packages/sim     shared deterministic simulation
packages/protocol shared message schemas
tools/asset-forge art generator
design-preview/  proposed (unapproved) art – never imported by apps
```

## Networking decision: Socket.IO over Supabase Realtime
Slime Volley needs one authoritative physics world shared by every phone. Snapshots go out at about 30 Hz and touch input must arrive within about 100 ms.

- **Supabase Realtime** has no server-side compute for game logic, so one phone would have to act as host. The Free plan also allows 100 messages per second and 200 concurrent connections per project ([limits](https://supabase.com/docs/guides/realtime/limits)). One 4-player room at 30 Hz already delivers about 120 messages per second, so a single game would exceed the Free quota.
- **Socket.IO** with a small Node server runs `packages/sim` authoritatively at 60 Hz, handles rooms natively, and has built-in reconnection. It can run on a LAN laptop during development and on one small container in production. No database is needed.

Socket.IO it is. Rendering never talks to sockets directly. It goes through the `NetClient` interface in `apps/client/src/net`, so we could later add a LAN host-phone transport (the BubbleGames model) without touching game code.

## Rules
- No new runtime dependency or external service without an entry in `docs/decisions/`.
- Pin exact dependency versions. Use Node LTS.
- Secrets live in env vars only (`.env` is git-ignored).
