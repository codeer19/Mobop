---
inclusion: always
---

# MOBOP — Product

MOBOP is a multiplayer party arcade for phones. Friends put their phones side by side on a table and the screens join into one shared game board. Game objects travel from one phone to the next across the physical gap.

## Pillars
1. **Phones become one board.** Every game is designed around the shared multi-screen surface. A game that would work equally well on one phone does not belong in MOBOP.
2. **Understood in five seconds.** One verb per game (flick, tap, drag). No tutorials longer than one screen.
3. **Short and loud.** Matches last 2–4 minutes. Rematch is one tap.
4. **Looks like a shipped game.** Professional 2D cartoon art with a single, consistent style (see `visual-design.md`).

## Games
| # | Game | Status |
|---|------|--------|
| 1 | Slime Volley | **Current focus.** Must be polished before any other game starts. |
| 2 | Ghost Chase | Future. Do not build. |
| 3+ | Other originals | Future. Do not build. |

## Slime Volley in one paragraph
Two teams share a volleyball court that spans 2–4 phones. The ball is Bloop, a squishy slime. When Bloop is on your phone, flick it to send it toward the net. Keep Bloop off your floor, land it on theirs. Four players (2 v 2) is the target demo.

## Audience and context
- Friends aged 12+ at a table, in a café, at a party. Mixed gaming skill.
- Phones lie flat in **portrait**, side by side, short edges facing the players.
- Sessions start from cold: nobody has an account. Join by QR code or 4-letter room code.

## Milestone gate (mandatory)
1. **M1 – Visual identity and asset pack** (current). Output lives in `design-preview/` only.
2. **User approval** of M1. Silence, a finished Figma file, or a completed task is **not** approval.
3. **M2+** – gameplay, networking, Android build. Only approved assets may be moved into production asset folders.

Until the user explicitly approves the visual direction, no agent may import anything from `design-preview/` into application code or start gameplay, networking or Android work.

## Brand
- Inspiration benchmark: BubbleGames (clean cartoon art, chunky rounded UI, phones-as-board). **Never copy** its logo, characters, layouts or artwork.
- Mascot: **Bloop**, an original lime slime with a ghost-like scalloped skirt and a curled droplet on top.
