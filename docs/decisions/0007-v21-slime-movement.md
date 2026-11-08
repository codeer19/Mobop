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

## v2.2 amendment (same day, after the user's real-phone test)
User: "I swipe on it, it just jumps, nothing else." Cause, from `apps/client/scripts/swipe-lab.ts`, which feeds human-like finger swipes through the real gesture and sim code:
- The client sent each swipe after its first 6 mm and 40 ms, while the finger was still speeding up. Every human swipe therefore arrived at power 0.02–0.3.
- At that power a flat swipe slid only 12–25 mm.
- Any swipe more than 20° above horizontal gave the same fixed 17 mm hop, from `PLAYER_JUMP_MIN_SPEED` 200.

Changes:
- **Gesture:** the whole swipe is measured. It is sent when the finger lifts, or earlier at 30 mm of travel, or 150 ms after it travelled 4 mm. Speed is the finger's average.
- **Ground launch:** a swipe more than 10° above horizontal launches the slime along the swipe direction, with launch velocity equal to the impulse vector. There is no fixed minimum hop.

| Constant | v2.1 | v2.2 |
|---|---|---|
| SWIPE_MIN / MAX_SPEED | 100 / 1000 | 80 / 500 |
| IMPULSE_MIN / MAX | 160 / 480 | 200 / 560 |
| GROUND_FRICTION | 1100 | 750 |
| JUMP_MIN_ANGLE | 20° | 10° |
| PLAYER_JUMP_MIN_SPEED | 200 | 0 |
| PLAYER_MAX_VX | 420 | 520 |

Lab results for a brisk 30 mm / 80 ms swipe:
- Flat: slides 136 mm (v2.1: 31 mm).
- 45°: launches at exactly 45° (v2.1: 47°, then a 17 mm hop).
- Straight up: jumps 89 mm.

In the e2e real-touch test (spec 15), the server's launch angle equalled the finger angle in every trial.

Open question for real phones: in 1v1 the slime can travel only about 50 mm between the walls, so an ordinary swipe already crosses the whole half court.
