import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.mobop.slimevolley',
  appName: 'MOBOP',
  webDir: 'dist',
  android: {
    // The game server runs on the LAN over plain http/ws (see docs/android.md).
    allowMixedContent: true,
    backgroundColor: '#7A4DF0',
  },
  server: {
    // Serve the bundled web app from http://localhost so ws:// to a LAN server is not mixed content.
    androidScheme: 'http',
    cleartext: true,
  },
};

export default config;
