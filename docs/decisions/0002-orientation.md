# 0002 — Display orientation: portrait phones, side by side

**Status:** proposed (2026-11-07)

## Options considered
1. **Portrait, side by side (chosen).** Four phones make a strip about 300 mm wide and about 150 mm tall. The court is a side view with the floor along the bottom edge.
2. Landscape, side by side. The strip is about 640 mm wide but only about 70 mm tall. Arcs are too flat to read, and four players can't reach a 64 cm table strip comfortably.
3. Top-down court with phones in a 2 × 2 grid. Volleyball's defining motion, the arc over the net, is lost in a top-down view.

## Why portrait
- Height matters for volleyball: tall arcs make Bloop visible longer, so play reads better and rallies are more fun.
- Each player sits in front of their own phone, and the phone is that player's zone. This makes the one-verb control obvious.
- The net falls on a physical seam between phones, so the table itself shows the teams.
- Portrait is the natural orientation for menus and the lobby, so the app never asks the user to rotate.

## Layout rules that follow
- The HUD sits in the top 130 px of each phone: both score pills, plus the touch counter for that phone's team. The timer shows only on the two phones beside the net.
- The net is drawn as two halves on the inner edges of the two middle phones, so the physical seam reads as the net.
- Floor height is 18 mm from the bottom, clear of the gesture bar.
- Alignment stripes in team colours run along the shared edges during arrangement.
