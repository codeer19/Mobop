# Deploying MOBOP

MOBOP has two parts:
- **Web client** (`apps/client`): static files, hosted on **Vercel**.
- **Game server** (`apps/server`): a long-running Node + Socket.IO process. Vercel can't run it (no long-lived WebSockets), so it goes on **Render** (or Fly.io / Railway).

## 1. Game server on Render
1. On https://render.com, New → Blueprint, pick this GitHub repo. Render reads `render.yaml`.
2. After the first deploy, note the URL, e.g. `https://mobop-server.onrender.com`. Check `https://<it>/health` answers `ok`.
3. Set `CORS_ORIGIN` to the Vercel URL (comma-separate several).

Free plan: the server sleeps after 15 minutes without traffic and takes about 50 s to wake on the first visit.

## 2. Web client on Vercel
Project settings → Environment Variables (Production), then redeploy:

| Variable | Value |
|---|---|
| `VITE_SERVER_URL` | the Render URL |
| `VITE_PUBLIC_WEB_URL` | the Vercel URL, e.g. `https://mobop.vercel.app` |

Build settings come from `vercel.json` (install `npm ci`, build `npm run build -w @mobop/client`, output `apps/client/dist`, SPA rewrites for `/j/CODE`).

## 3. Android app
Build with the same two variables so the app knows the server and its QR codes open the web app:
```
cd apps/client
$env:VITE_SERVER_URL='https://mobop-server.onrender.com'; $env:VITE_PUBLIC_WEB_URL='https://mobop.vercel.app'
npm run build; npx cap sync android; cd android; .\gradlew.bat assembleDebug
```

## LAN play (no internet)
`npx tsx apps/server/src/main.ts` still serves the client and prints the LAN URL, as before.
