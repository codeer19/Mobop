import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The client talks to the Socket.IO server at VITE_SERVER_URL (default: same host, port 3001).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
