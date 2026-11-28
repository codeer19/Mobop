# 0010: QR scanning and public hosting

Date: 2026-11-07. Status: accepted (user: "make the QR code scanning and QR codes work and deploy it on Vercel and on my GitHub").

## QR codes
- A room QR encodes `<web app>/?join=CODE`, plus `&server=<game server>` when the game server is not the web app's own origin. `<web app>` is `VITE_PUBLIC_WEB_URL` if set at build time, else the page origin. In LAN mode it stays `http://<lan>:3001/?join=CODE`. A phone's normal camera app can open it.
- In-app scanner: `getUserMedia` + the browser's `BarcodeDetector`, with **jsQR 1.4.0** (Apache-2.0, no dependencies) as the fallback for browsers without it (iOS Safari, older WebViews). jsQR is a new runtime dependency, lazy-loaded in its own 47 kB (gzip) chunk.
- The Android app declares the CAMERA permission; Capacitor's WebChromeClient asks for it at runtime.

## Hosting
- **Web client: Vercel** (static, `vercel.json`).
- **Game server: not Vercel.** Vercel Functions cannot keep a Socket.IO connection open or run a 60 Hz room loop. The server needs a long-running Node host with WebSockets. `render.yaml` is a one-click Render Blueprint (free plan: it sleeps after 15 min idle and takes about 50 s to wake). Fly.io or Railway work the same way with `npm run start -w @mobop/server`.
- The Vercel build gets `VITE_SERVER_URL=<server>` and `VITE_PUBLIC_WEB_URL=<vercel url>`; the server gets `CORS_ORIGIN=<vercel url>`.
