# 0007: v2.1 slime movement (swipe impulses, team-side movement, smaller slimes)

Date: 2026-11-07. Status: accepted (user brief "SLIME MOVEMENT & PHYSICS OVERHAUL"). Extends 0006; rules in `.kiro/steering/gameplay-rules.md` (v2.1).

## Problems found in v2
- A tap made the slime hop (`hit.ts` tap intent). The user does not want this.
- A swipe overwrote the slime's velocity instead of adding to it, so there was no momentum.
- `GROUND_DECEL` was high, so a dash stopped after 7 to 23 mm.
- `slimeXRange` confined each slime to its own phone, so teammates' phones were unreachable.
- `PLAYER_RADIUS_MM` was 12.

## Decision
- A swipe needs at least 4 mm of screen travel. Taps send nothing, and the sim ignores `tap` (it stays in the protocol for wire compatibility).
- A swipe counts anywhere on the player's own phone. The brief said "touches their slime", but requiring the touch to start on the slime was too strict for fingers in v1 and v2.
- `applySwipe` adds an impulse of `IMPULSE_MIN..IMPULSE_MAX` (160..480 mm/s, by swipe power) along the swipe direction.
  - On the ground, the horizontal part pushes the slime along the floor. A swipe more than 20° above horizontal jumps, at 200..480 mm/s upward.
  - In the air, the horizontal part steers at 0.75 strength, a downward part dives, and one upward boost per airtime gives 0.6 of a jump.
  - Caps: `PLAYER_MAX_VX` 420 mm/s, `PLAYER_MAX_SPEED` 600 mm/s.
- Physics: `PLAYER_GRAVITY` 1100, `GROUND_FRICTION` 1100 mm/s², `PLAYER_AIR_DRAG` 0.15. A full jump stays airborne for 0.87 s and peaks at 100 mm.
- Swipe power maps `SWIPE_MIN_SPEED..SWIPE_MAX_SPEED` (100..1000 mm/s) to 0..1. The cooldown is 4 ticks (67 ms), and a swing lasts 21 ticks (0.35 s). A hit carries 0.35 of the slime's velocity.
- `slimeXRange(court, team)` covers the whole team side. The net plane is a wall for slimes over the full height.
- `PLAYER_RADIUS_MM` is 8, one constant for every slime. The ball radius stays 9.
- The client predicts the local slime with the sim's own `applySwipe` and `slimeSubstep`, and the server stays authoritative. The client sends a swipe early once it has ≥ 6 mm of travel and ≥ 40 ms of duration.

## Before / after (sim numbers)
| | v2 | v2.1 |
|---|---|---|
| Slime radius | 12 mm | 8 mm |
| Full jump airtime | 0.63 s | 0.87 s |
| Tap | hop 0.37 s | nothing |
| Glide, weak / medium / strong swipe | 7 / 15 / 23 mm | 14 / 41 / 80 mm |
| Swipe cooldown | 117 ms | 67 ms |
| Reach the teammate's phone | impossible | 0.25 s |

## Open questions (real-phone test, task 29)
- Hits need the ball in front of the slime (QA lab: a 450 to 600 ms window when the ball is 8 to 16 mm ahead, almost none when it is behind). This is sensitive to swipe angle error.
- Full-power hits often reach the far wall.
- Teammates currently pass through each other.
