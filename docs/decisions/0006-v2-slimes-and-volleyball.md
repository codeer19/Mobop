# 0006 — v2 gameplay: slime players plus a separate volleyball

**Status:** accepted (2026-11-07, user correction). Replaces the v1 control and ball rules. Decision 0004 still applies to the ball's floaty physics scale.

## Audit: v1 against the corrected concept
| Area | v1 (implemented) | Required | Action |
|---|---|---|---|
| Ball | Bloop the slime was the ball | A real cartoon volleyball, a separate object | New ball sprite and art. The sim `Ball` stays, with spin added. |
| Players | No player characters. Your phone was your "zone". | One slime per player, moved by swipes | New `PlayerBody` in the sim, rendered by the client |
| Control | Tap or swipe anywhere hit the ball while it was over your phone | Swipe dashes your slime; the slime hits the ball on contact | Rewrite the sim hit rules |
| Power | Swipe velocity × gain, clamped | Normalised swipe power with min and max | `swingPower` 0..1 maps to hit speed |
| Scoring | Ball on the floor → point (kept); 3-touch fault; first to 7, win by 2, cap 11; 3:00 clock | Ball on the floor only; first to 5, configurable | Remove the fault, clock and win-by-2 rules |
| Serve | Bloop hangs 4 s and the serving team taps it | Reset and the next rally starts | Ball hangs 1.5 s above the server's side, then drops |
| 1v1 / 1v2 / 2v2 | Already supported by auto-balanced teams and the court layout | Same | Keep. Fix 3 players to Coral×1 vs Cyan×2. |
| Cross-device | One authoritative world in mm; phones are cameras | Same | Keep |
| Networking | Authoritative server, 30 Hz snapshots, interpolation | Same, plus slimes | Snapshots gain `players[]` and `ballAngle`. The local slime is predicted on the client for responsiveness. |
| Lobby, arrange, results, reconnect | Implemented and tested | Same | Keep, with a small court diagram in the lobby |

## Kept
The `packages/sim` architecture (pure, deterministic, 60 Hz), the court layout, the net capsule with swept collision, the protocol package, the room server, the net client (interpolation, clock sync, session restore), every screen except gameplay internals, the e2e harness, and the Android build.

## Art
The slimes reuse the approved character rig (Bloop, Pip, Splash, Jam, Zest), with movement poses generated from the same rig. The volleyball is new art, generated in `tools/asset-forge` because no image-generation tool or Figma connection is available. The user requested it in this change; it is presented for review.
