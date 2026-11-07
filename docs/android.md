# Android build and LAN play

## What you need
- JDK 21 (`C:\Program Files\Java\jdk-21` on this machine).
- Android SDK at `%LOCALAPPDATA%\Android\Sdk` with platform 36 and build-tools 36/35. These were installed with the command-line tools on 2026-11-07. `apps/client/android/local.properties` points to the SDK and is git-ignored.

## Build the debug APK
```
npm run build -w @mobop/client
cd apps/client
npx cap sync android
cd android
set JAVA_HOME=C:\Program Files\Java\jdk-21
gradlew.bat assembleDebug
```
The output is `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`. The latest copy is in `dist/apk/mobop-slime-volley-debug.apk`.

Package `app.mobop.slimevolley`, minSdk 24, targetSdk 36. The app is portrait-only and keeps the screen on. It ships the approved launcher icons, the adaptive icon and the splash screen.

## Play on a LAN
1. On a laptop on the same Wi-Fi: `npm run build -w @mobop/client`, then `npx tsx apps/server/src/main.ts`. The server prints `MOBOP server: http://<ip>:3001`.
2. Phones with the APK: tap PLAY. The first time, the app asks for the game server; enter the printed address.
3. Phones without the APK: open `http://<ip>:3001` in the browser. The room QR code links there too.
4. Allow Node through the Windows firewall on private networks, otherwise phones can't connect.

Optional server env: `PORT`, `HOST`, `HOLD_MS`, `POINTS_TO_WIN`, `MATCH_SECONDS`, `CORS_ORIGIN`, `CLIENT_DIST`.

## Screen size
The APK reads the physical screen density through the native `DeviceMetrics` plugin (`DeviceMetricsPlugin.java`), so Bloop and the court have the same physical size on every phone. In a browser, use Settings → SCREEN SIZE with a bank card.

## Not verified yet
The APK has not been run on a device or an emulator (there is no system image on this machine). Task 16 covers this: install it on 2–4 real phones, check 60 fps, haptics and the screen-size detection, then tune the physics (decision 0004).

Install with: `adb install -r dist\apk\mobop-slime-volley-debug.apk` (adb is in `%LOCALAPPDATA%\Android\Sdk\platform-tools`).
