# Figma

## Status: blocked, waiting for sign-in
The Figma Power is installed, but its MCP server `power-figma-figma` (`https://mcp.figma.com/mcp`) reports **not connected**, so `whoami` and every write tool fail. No Figma file has been created yet.

To unblock:
1. In Kiro, open the **Powers** panel (or the MCP Servers view), find **figma**, and connect or sign in. This opens Figma's OAuth page.
2. Writing to the canvas through the remote server needs a Figma account with edit access. A Full seat is needed to write outside your drafts.
3. Tell Kiro it is connected. Kiro then checks with `whoami` and builds the file described below.

Once connected, Kiro will report the tools the server actually exposes before using them.

## Planned file: "MOBOP — Slime Volley"
| Page | Contents |
|---|---|
| 00 Cover | Contact sheet |
| 01 Foundations | Colour variables (collection `mobop/color`, the tokens in `visual-design.md`), text styles (Lilita One, Nunito 800/900), radius and spacing variables |
| 02 Brand | MOBOP wordmark, Slime Volley logo, app icon, game tile |
| 03 Characters | Bloop model sheet, expressions, poses, friends |
| 04 Components | Button (variants: kind × state), IconButton, CodeTile (filled/empty/focus), PlayerRow (ready/waiting/empty), ScorePill (coral/cyan), TimerPill, TouchPips, Toast, Banner, PositionBadge, QRCard, Avatar |
| 05 Screens | Frames at 390×844: 01–08, plus the 4-phone board |
| 06 Game art | Court backgrounds, net halves, FX sprite sheets |

## Doing it by hand in the meantime
Every asset in `design-preview/` has an `.svg` source. Dragging an SVG into Figma creates editable vector layers. Text from the screen SVGs stays editable if Lilita One and Nunito are installed locally (font files are in `tools/asset-forge/fonts/`).
