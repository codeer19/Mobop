---
inclusion: always
---

# Slime Volley — Gameplay Rules (v0.1, proposal)

## Board
- Phones lie in **portrait**, side by side, in one row. The court is a side view: floor along the bottom of every phone, sky above.
- The net stands on the seam between the two teams' phones.
- Team **Coral** plays on the left, Team **Cyan** on the right.

| Players | Phones | Layout |
|---|---|---|
| 2 | 2 | 1 v 1. Net on the centre seam. |
| 3 | 3 | 2 v 1. The solo side is one phone wide, so its half is smaller, which offsets the missing teammate. |
| 4 | 4 | 2 v 2. Ideal demo. |

## Control: one verb
- **Flick** Bloop when it is on your phone. The touch must start within 1.6 × Bloop's radius of Bloop. Flick direction and speed set the hit impulse, clamped to a max power.
- **Tap** on Bloop: a soft vertical bump, useful for setting up a teammate.
- You can only hit Bloop while it is on **your own** phone. Your phone is your zone.
- Per-player cooldown: 250 ms between hits.

## Rally rules
- A team may touch Bloop at most **3 times** before it crosses the net. A 4th touch is a fault.
- A point goes to the other team when Bloop:
  - touches the floor on your side,
  - or you commit a 4-touch fault.
- Bloop bounces off the net and the outer side walls of the court (the far edges of the outermost phones), so it can never go out. The sky has no ceiling. Bloop always falls back.
- Bloop can be hit only while its centre is over the hitter's own screen, not while it is in the gap between phones.

## Match
- Rally scoring. **First to 7**, win by 2, hard cap at 11.
- Match timer: **3:00**. At 0:00 the leader wins. If tied, the next point wins (golden point).
- Serve: Bloop gets a soft toss upward from above the serving team's side, so players have about 1.4 s to react. The team that lost the last point serves.
- A 3-2-1 countdown runs only at match start and when a paused match resumes. Between points there is a 1.5 s celebration pause, then the next serve toss.
- Back to Lobby (on the results screen) sends the whole room back to the lobby, with ready flags cleared. Rematch needs a vote from every connected player.

## Feel targets
- A normal hit arc lasts 1.2–1.8 s and peaks near the top of the screen. Bloop must stay readable at full speed: it never moves more than 40% of a phone's width per frame. When Bloop is above the screen, each phone shows a marker at the top edge (see decision 0004).
- Every hit triggers squash and stretch, a hit spark in the hitter's team colour, a sound and haptics.
- Bloop reacts emotionally: **happy** when idle, **shocked** when falling fast near the floor, **angry** after a power hit, **excited** after a point, **sad** on the losing floor, **mischievous** while serving.

## Out of scope for v1
Player roles, power-ups, items, story, ranked play, more than 4 players.
