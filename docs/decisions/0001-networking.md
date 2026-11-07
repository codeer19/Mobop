# 0001 — Networking: authoritative Socket.IO server

**Status:** proposed (2026-11-07)

## Context
Slime Volley needs one physics world shared by 2–4 phones. Snapshots go out at about 30 Hz, input latency must stay under about 100 ms, and the game needs room codes and reconnection.

## Options
| | Socket.IO + Node | Supabase Realtime |
|---|---|---|
| Server-side game logic | Yes. Runs `packages/sim` | No. One phone must host the simulation |
| Throughput | Limited only by our container | Free plan: 100 msg/s per project ([limits](https://supabase.com/docs/guides/realtime/limits)). One 4-phone room at 30 Hz is about 120 msg/s |
| Rooms and reconnection | Built in | Channels plus Presence; reconnection is handled by the client |
| Infrastructure | One small Node process, no DB | Hosted, no code to run |
| LAN/offline play | Server can run on a laptop | Requires internet |

## Decision
Use Socket.IO 4 with an authoritative Node server. No database. Clients use a `NetClient` interface, so a later host-phone LAN transport (the model BubbleGames uses) can replace it without changes to game code.

## Consequences
- We must host one Node process for internet play.
- The deterministic simulation in `packages/sim` is also runnable on a phone, which keeps the host-phone option open.
