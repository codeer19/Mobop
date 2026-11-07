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

Rules: draw every slime with `slime()`/`bloop()`, and use only colours from `tokens.mjs`.
