# 0004 — Physics scaled to a 150 mm court

**Status:** accepted (2026-11-07), to be re-tuned on real phones

## Problem
The first constants (gravity 2600 mm/s², max speed 2100 mm/s) were real-world-ish values. On a court only ~150 mm tall, a typical hit spent about 90% of its flight above the top of the screen (apex ~300 mm above it), an untouched serve hit the floor 0.27 s after it started, and power hits broke the 40%-of-phone-width-per-frame readability rule. These numbers were measured by `packages/sim/test/tuning.test.ts`.

## Decision
The world stays in millimetres, but the physics is slowed down to fit the phones. The ball's apex should sit near the top of the screen and an arc should take about 1.5 s.

| Constant | Old | New | Why |
|---|---|---|---|
| GRAVITY | 2600 | 450 | `g = 8h/T²` with h ≈ 100 mm and T ≈ 1.5 s gives ≈ 355; rounded up for snappier falls |
| MAX_SPEED | 2100 | 520 | Max travel is 8.7 mm/frame, far under the 28 mm/frame (40%) limit |
| MAX_UP_SPEED (new) | – | 360 | Caps the apex at about 50 mm above the top of the screen from a typical hit height |
| MIN_UP_SPEED | 600 | 220 | Every hit still lifts Bloop |
| FLICK_GAIN | 1.0 | 0.4 | A brisk human swipe (~1000 mm/s) becomes a ~400 mm/s hit |
| TAP_UP_SPEED | 1500 | 300 | A soft set for a teammate |
| POWER_HIT_SPEED | 1700 | 440 | Top ~15% of the hit range |
| SHOCK_SPEED / SHOCK_HEIGHT_MM | 1200 / 45 | 300 / 30 | Scaled to the new speeds |
| SERVE_TOSS_SPEED (new) | – | 250 | Serve tosses up instead of dropping, giving ~1.4 s to react |

## Consequences
- Off-screen time is short and bounded. Clients draw a top-edge marker (Bloop's face plus an arrow) at Bloop's x position while it is above the screen.
- These are starting values. The final tuning happens with four real phones in task 16.
