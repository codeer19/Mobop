# @mobop/client

React 19 + Phaser 3 web client for Slime Volley, packaged for Android with Capacitor.
React owns the screens (`src/ui`), Phaser renders the court (`src/game`), and all networking goes through the `NetClient` / `GameStateSource` contract in `src/net/contract.ts`.

## Develop

From the repo root (one terminal each):

```
npm run dev:server     # Socket.IO game server on :3001 (tsx watch)
npm run dev:client     # Vite dev server on :5173, also on the LAN (--host)
```

Open `http://<laptop-ip>:5173/` on each phone. A page served by Vite (port 5173 or 4173) talks to the game server on the same host at port 3001.

Checks:

```
npm run typecheck -w @mobop/client
npx tsc -p apps/client/tsconfig.test.json   # tests and src/net
npm test -w @mobop/client                   # vitest --run
node apps/client/scripts/shoot.mjs          # screenshots to docs/qa/client-v1/ (builds, starts and stops its own servers)
```

## Build

```
npm run build -w @mobop/client              # tsc + vite build into apps/client/dist
npm run android:debug -w @mobop/client      # build, cap sync, debug APK
```

The game server serves `apps/client/dist` itself (override with `CLIENT_DIST`), so on a LAN the phones only need the server's address.

## Game server address

The client picks the server in this order:

1. `?server=<url>` in the page address (stored, then removed from the address bar). Join links and QR codes can carry it.
2. The address saved in Settings → GAME SERVER (localStorage `mobop.serverUrl`). PLAY asks for it when nothing is known.
3. `VITE_SERVER_URL` at build time, e.g. `VITE_SERVER_URL=http://192.168.1.20:3001 npm run build -w @mobop/client`.
4. The page's own origin when the game server served the page.
5. `<host>:3001` when the page comes from Vite dev or preview.

The Android app (served from `http://localhost`) has no origin to fall back on, so it needs 1, 2 or 3.

Server side env (see `apps/server/src/main.ts`): `PORT` (default 3001), `HOST`, `CORS_ORIGIN`, `CLIENT_DIST`.

## Practice mode

`/?practice=1` runs `@mobop/sim` in the browser on a 2-phone court: you are Coral, an invisible bot plays Cyan. No server needed.

- `&to=N`: points to win (1–11), e.g. `/?practice=1&to=1` for a quick results screen.
- `&bot=0`: no bot; Bloop simply lands on the Cyan floor.

Practice mode is not linked from the menu.

## Debug hook (`window.__mobop`)

Used by Playwright (`tests/e2e`) and `scripts/shoot.mjs`:

| Method | Returns |
|---|---|
| `frame()` | the interpolated `RenderFrame` this phone is drawing, or `null` |
| `court()` | the board layout (`Court`, from `game:layout`), or `null` |
| `flickAtBall(vx, vy)` | sends a flick that starts at the rendered ball (world mm/s) |

It is installed:

- always in practice mode;
- in the online flow only when the build sets `VITE_DEBUG_HOOK=1`, e.g. `VITE_DEBUG_HOOK=1 npx vite build`. It does not depend on `DEV` or `--mode`.

Never ship a store build with `VITE_DEBUG_HOOK=1`.

## Screen size

Each phone reports its physical width in mm. On Android the native `DisplayMetrics` value is used. On the web, or to override it, Settings → SCREEN SIZE has a slider: hold a bank card upright on the screen and match the bar to the card's short side (53.98 mm). "Use detected" removes the manual value and returns to the native one.
