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
| 1 | Slime Volley | Playable. Do not change its gameplay while building Ghost Chase. |
| 2 | Ghost Chase | **In progress** (user brief 2026-11-07, `.kiro/specs/ghost-chase/`). Art ✅ approved by the user on 2026-11-07 ("approved"): every file in `design-preview/ghost-chase/` as of commit `a5ad832`, including the arcade home and game card mocks. |
| 3 | Bumper Bash | **In progress** (user brief 2026-11-07, `docs/decisions/0009-bumper-bash.md`). Art ✅ approved by the user on 2026-11-07 ("approved"): every file in `design-preview/bumper-bash/` as of commit `a401720`, including the tangerine orange car (palette exception, Bumper Bash only) and coral/cyan/lime car colours (no teams in Bumper Bash). |
| 4+ | Other originals | Future. Do not build. They register in the arcade game registry when they exist. |

The app opens on the **arcade home screen**: a list of game cards built from a game registry. Choosing a card opens that game's create/join flow. Joining by code or link always lands in the game the room was created for.

## Ghost Chase in one paragraph
One tiny ghost runs on its own along one continuous track that spans 2–4 phones and loops from the last phone back to the first. Tap to jump over ground obstacles, swipe down to slide under overhead ones. The phone that currently shows the ghost has control; control passes to the next phone with the ghost. Everyone shares one distance score. One hit ends the run. It is not a tag game and there is never more than one ghost.

## Slime Volley in one paragraph
Two teams share a volleyball court that spans 2–4 phones. The ball is Bloop, a squishy slime. When Bloop is on your phone, flick it to send it toward the net. Keep Bloop off your floor, land it on theirs. Four players (2 v 2) is the target demo.

## Audience and context
- Friends aged 12+ at a table, in a café, at a party. Mixed gaming skill.
- Phones lie flat in **portrait**, side by side, short edges facing the players.
- Sessions start from cold: nobody has an account. Join by QR code or 4-letter room code.

## Milestone gate (mandatory)
1. **M1 – Visual identity and asset pack.** Done. Output is in `design-preview/`.
2. **User approval of M1.** ✅ **Approved by the user on 2026-11-07** ("the art is approved"). This covers visual direction v1, i.e. every asset in `design-preview/` as of commit `8b7ab45`.
3. **M2+ (current)** – gameplay, networking, Android build. Only approved assets may be moved into production asset folders.

Rules that still apply:
- Application code imports assets only from `apps/client/src/assets/` (via `manifest.ts`), never from `design-preview/` directly.
- Any new or changed art (a new pose, a new screen, a redesign) is a new proposal. It goes into `design-preview/` and needs explicit user approval before it ships. Silence or a finished task is not approval.

## Brand
- Inspiration benchmark: BubbleGames (clean cartoon art, chunky rounded UI, phones-as-board). **Never copy** its logo, characters, layouts or artwork.
- Mascot: **Bloop**, an original lime slime with a ghost-like scalloped skirt and a curled droplet on top.
