---
inclusion: fileMatch
fileMatchPattern: ["**/*.ts", "**/*.tsx", "**/*.mjs", "**/*.js"]
---

# Coding Standards

## TypeScript
- `strict: true`, `noUncheckedIndexedAccess: true`. Do not use `any`. Use `unknown` plus narrowing at trust boundaries.
- Validate every network message with the zod schemas in `packages/protocol` before use, on both client and server.
- Use named exports. Use one component or class per file when it exceeds about 150 lines.
- File names: `kebab-case.ts`. React components: `PascalCase.tsx`.

## Simulation (`packages/sim`)
- Pure and deterministic: `step(state, inputs, dt) → state`. Do not call `Date.now()`, `Math.random()` (use the seeded RNG in state) or any I/O.
- Use a fixed timestep of `1/60` s. Units are mm, s and mm/s.
- Every rule in `gameplay-rules.md` has a unit test. Invariants such as "score never decreases" and "Bloop never tunnels through the net" have fast-check property tests.

## Phaser
- Scenes only render and forward input. Rules belong in `packages/sim`.
- Load assets from the manifest in `apps/client/src/assets/manifest.ts`. Do not hard-code asset paths in scenes.
- Assets from `design-preview/` are forbidden in app code (see `product.md`).

## React
- Use function components and hooks. Keep state close to where it is used. Room state comes from one `useRoom()` store.
- Use design tokens from `apps/client/src/ui/tokens.ts`, which mirrors `visual-design.md`. Do not hard-code hex values in components.

## Git
- Use small commits with a conventional prefix (`feat:`, `fix:`, `art:`, `docs:`, `test:`, `chore:`).
- Make a checkpoint commit before any large or cross-area change.
- Do not force-push and do not rewrite shared history.

## Testing
- Unit tests: `npm test -w <pkg>` with `vitest --run`.
- E2E: Playwright opens 2–4 browser contexts as phones against a local server.
