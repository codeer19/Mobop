# 0005 — Security posture for LAN play

**Status:** accepted (2026-11-07). Revisit before any public internet deployment.

## Context
QA-13: CORS defaults to `*`, there is no per-IP limit on `room:join`, and there are 23⁴ = 279 841 possible room codes.

## Decision
For the v1 LAN party setup this is acceptable. The server runs on a laptop on the players' own network, rooms are short-lived and in memory, and nothing personal is stored. The trust boundaries are already enforced: every payload is validated with zod, `playerId` comes only from the server's socket binding, seat tokens are 128-bit random, and inputs and control events are rate-limited per socket.

## Before a public deployment
- Set `CORS_ORIGIN` to the real web origin. The APK origins are added automatically.
- Add a per-IP token bucket on `room:create` and `room:join`, plus a short lockout after repeated `not_found` answers.
- Put the server behind TLS (wss) and remove `allowMixedContent` / cleartext from the Android config.
- Consider 5-letter room codes.
