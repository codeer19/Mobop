---
inclusion: always
---

# Slime Volley — Gameplay Rules (v2, 2026-11-07, replaces v1)

Simple arcade volleyball across phones. Every player controls a **slime character** on their own phone. One shared **volleyball** flies across all phones. Slimes and the ball are separate objects.

## Board
- Phones lie in **portrait**, side by side, in one row. The court is a side view: the floor runs along the bottom of every phone and the sky is above.
- Team **Coral** plays on the left phones, Team **Cyan** on the right phones. The net stands on the seam between the two teams.
- Teams are chosen automatically from the player count:

| Players | Format | Phones (left → right) |
|---|---|---|
| 2 | 1v1 | Coral · Cyan |
| 3 | 1v2 | Coral · Cyan · Cyan |
| 4 | 2v2 | Coral · Coral · Cyan · Cyan |

- Each slime may move anywhere on **its team's side** of the court, including teammates' phones (the gap between same-team phones is open space). The **net plane is a wall for slimes over the full height**, and the outer court edges are walls. The ball is not restricted by this: it flies over the net.
- All slimes are the same size (`PLAYER_RADIUS_MM`, one constant), smaller than before, in world mm. Every phone therefore draws them at the same physical size.

## Control: swipe (v2.2, 2026-11-07)
The slime goes in the direction you swipe, and a bigger or faster swipe sends it farther.
- Only a real **swipe** moves your slime: at least 4 mm of travel on the screen. Taps and touches do nothing. Swipes count anywhere on your own phone; you don't have to start on the slime. Each touch sends at most one swipe.
- The **whole swipe** is measured, not its slow start. It is sent when the finger lifts, or earlier once it has travelled 30 mm or 150 ms after it became a swipe. Its direction and speed are the finger's average from touchdown (at least 25 ms). If the last 150 ms were faster (hold or drift, then flick), that window is used.
- A swipe is an **impulse** added to the slime's momentum, in the swipe direction. Average swipe speed 80 mm/s is power 0, 500 mm/s is power 1 (capped). The impulse is 200–560 mm/s.
- **On the ground:** a swipe more than 10° above horizontal launches the slime **along the swipe direction** (launch velocity = the impulse vector; if its upward part would exceed 480 mm/s, the whole vector is scaled down so the direction is kept). There is no fixed minimum hop. Flatter swipes push the slime along the floor. Downward parts are ignored on the ground.
- **In the air:** sideways swipes steer (0.75 of the impulse), downward swipes dive, and one extra upward boost (0.6 of a jump) is allowed per airtime, refilled on landing. Slime speed is capped at 520 mm/s horizontal and 600 mm/s overall.
- Momentum physics for slimes: gravity 1100 mm/s², light air drag, ground friction 750 mm/s² (a push glides, then settles), and landing without bounce. A gentle swipe slides about half a phone, a brisk one onto the next phone. A full jump stays airborne about 0.87 s.
- Each swipe opens a short **swing** (0.35 s). If your slime touches the ball during the swing, the ball is hit in the swipe direction plus part of the slime's own velocity, so faster swipes and faster slimes hit harder, up to a cap. One swing hits at most once.
- If the slime touches the ball without an active swing, the ball bounces off its round body (a passive bump).
- Input cooldown: 70 ms between swipes per player.

## Scoring
- A point is scored **only** when the **ball** touches the floor. The team on the **other** side of where it landed gets 1 point, and exactly one point is awarded per landing.
- Slimes touching the floor never score anything.
- After a point there is a 1.5 s pause. Then all slimes return to their start spots, and the ball hangs above the serving team's side for up to 1.5 s before it drops. The team that lost the point serves. The first serve of a match goes to a random team.
- **First to 5 wins** (configurable). There is no time limit, no touch limit, and no win-by-2.

## Physics feel
- The ball is floaty: low gravity, bounces off walls and the net, and spins with hits.
- Slimes are snappy: stronger gravity, quick dashes, squash on landing.
- The ball never moves more than 40% of a phone's width per frame.

## Out of scope
Player roles, power-ups, items, story, ranked play, more than 4 players.
