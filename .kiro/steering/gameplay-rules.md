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

- Each player's slime stays on **their own phone**. It can't leave its phone's x-range or pass the net. Teammates share their team's side, so the ball passes freely between teammates' phones and over the net.

## Control: swipe
- **Swipe** in any direction to dash your slime that way. Upward swipes jump, but only from the ground. In the air a swipe can steer sideways or slam down, never lift, so slimes can't fly. The swing still hits the ball in the full swipe direction.
- Swipe speed sets the power. It is normalised to 0..1 between a minimum and a maximum swipe speed, so long or very fast swipes are capped.
- **Tap** for a small hop straight up.
- Each swipe opens a short **swing** (0.35 s). If your slime touches the ball during the swing, the ball is hit **in the swipe direction**. Hit speed rises from a gentle minimum to a capped maximum with the swipe's power. One swing hits at most once.
- If the slime touches the ball without an active swing, the ball just bounces off its round body (a passive bump).
- Input cooldown: 120 ms between swipes per player.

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
