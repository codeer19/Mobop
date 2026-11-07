export * from './contract.js';
export { createNetClient, netDebugStats, type NetClientOptions } from './net-client.js';
export { SESSION_STORAGE_KEY, memoryStorage, type SessionStorage, type StoredSession } from './session-store.js';

/** Default Socket.IO server URL: VITE_SERVER_URL if set, else the page's host on port 3001. */
export function serverUrlFromLocation(): string {
  // Written as `import.meta.env.VITE_SERVER_URL` so Vite can replace it statically at build time.
  const configured = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
  if (configured) return configured;
  const loc = (globalThis as { location?: Pick<Location, 'protocol' | 'hostname'> }).location;
  if (!loc) return 'http://localhost:3001';
  return `${loc.protocol}//${loc.hostname}:3001`;
}
