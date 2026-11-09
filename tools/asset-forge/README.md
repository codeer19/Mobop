# asset-forge

Generates all MOBOP art from code. Output goes to `design-preview/`, which holds proposed assets only.

```
npm install
npm run fonts   # downloads Lilita One + Nunito (OFL) into fonts/
npm run forge   # wipes and regenerates design-preview/ (about 300 files)
```

| File | What it draws |
|---|---|
| `src/tokens.mjs` | Palette, a mirror of `.kiro/steering/visual-design.md` |
| `src/bloop.mjs` | The slime rig: body, tufts, faces, arms, squash and stretch, plus the 5 characters |
| `src/branding.mjs` | Wordmark, Slime Volley logo, app icon, game tile, net, palette and type sheets |
| `src/gameart.mjs` | Court sky and floor, net halves, clouds, FX (spark, splat, puff, confetti) |
| `src/ui.mjs` | UI components and icons |
| `src/screens.mjs` | The 390×844 screens and the 4-phone board |
| `src/forge.mjs` | Exports, sprite sheets, preview boards, README and manifest |
| `src/text.mjs` | Glyph outlines for logos, and `<text>` helpers |
| `src/lib.mjs` | Path DSL (deformable), shapes, and resvg rendering |
| `src/ghost.mjs` | Ghost Chase runner rig (one rig for every frame) |
| `src/chase-world.mjs` | Ghost Chase scale, animations, obstacles, environment, seam markers |
| `src/chase-ui.mjs` | Ghost Chase UI, arcade game cards and screen mocks |
| `src/chase.mjs` | Ghost Chase exports, GIF previews, contact sheet, README (writes only `design-preview/ghost-chase/`) |
| `src/gif.mjs` | Minimal GIF encoder for animated previews |
| `src/promote-ghost-chase.mjs` | Copies approved Ghost Chase art to `apps/client/src/assets/ghost-chase/` (needs `--user-approved`) |

Rules: draw every slime with `slime()`/`bloop()`, and use only colours from `tokens.mjs`.
