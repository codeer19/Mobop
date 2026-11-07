# 0003 — Art pipeline: code-generated vector art

**Status:** proposed (2026-11-07)

## Context
- No image-generation tool or MCP server is installed in this Kiro environment.
- The Figma Power's MCP server (`power-figma-figma`, `https://mcp.figma.com/mcp`) is installed but **not connected**. It needs the user to sign in with Figma OAuth before any tool can be called.
- The brief requires one character that looks identical across 30+ poses and expressions, and it rules out generic AI illustration.

## Decision
All art is generated from code in `tools/asset-forge`:
- One parametric rig (`src/bloop.mjs`) draws every slime. Squash, stretch, lean and lift deform each point of the shapes, so the outline width stays constant.
- Text uses the real Lilita One and Nunito fonts (OFL). Logo letters are glyph outlines read with opentype.js, and UI text stays live `<text>` so it remains editable after a Figma import.
- `@resvg/resvg-js` renders the SVGs to transparent PNGs at 1x/2x/4x.

## Consequences
- Every asset is an editable SVG and can be dragged into Figma as vector layers.
- Any change to the palette or the rig regenerates all assets consistently (`npm run forge`).
- Painterly textures are not possible. The style is deliberately flat cel shading.
- resvg 2.6.2 workaround: element-level `opacity` is rewritten to fill/stroke opacity, and screen bitmaps are embedded in preview boards. Some layer and clip combinations crash this resvg version.
