import { useSyncExternalStore } from 'react';
import { createNetClient, getServerUrl, onServerUrlChange, setServerUrl, type NetClient, type NetView } from '../net/index.js';

/** View shown while no game server is known (APK first run): nothing to connect to. */
export const NO_SERVER_VIEW: NetView = { status: 'idle', session: null, room: null, court: null, paused: null, lastError: null };

let client: NetClient | null = null;
let clientUrl: string | null = null;
let unsubscribeClient: (() => void) | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of [...listeners]) l();
};

/** Forwards the current client's changes to our listeners (only while someone listens). */
function attach(): void {
  unsubscribeClient?.();
  unsubscribeClient = client && listeners.size > 0 ? client.subscribe(emit) : null;
}

/**
 * The app's network client for the current server URL. Created lazily once a URL is known
 * (null before that), and recreated (old one disposed) when the server URL changes.
 */
export function getNetClient(): NetClient | null {
  const url = getServerUrl();
  if (url !== clientUrl || (url !== null && !client)) {
    const old = client;
    clientUrl = url;
    client = url !== null ? createNetClient({ url }) : null;
    attach();
    old?.dispose();
  }
  return client;
}

// Any server change (settings field, `?server=` link) switches the client and re-renders.
onServerUrlChange(() => {
  getNetClient();
  emit();
});

/** Saves the game server (null = forget it); the listener above switches the client over. */
export function changeServer(url: string | null): void {
  setServerUrl(url);
}

/** Room store: the immutable NetView, re-rendering on every change (and on server changes). */
export function useRoom(): NetView {
  return useSyncExternalStore(subscribe, getView);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      unsubscribeClient?.();
      unsubscribeClient = null;
    }
  };
}

const getView = (): NetView => client?.getView() ?? NO_SERVER_VIEW;

export const NAME_KEY = 'mobop.name';
export const NAME_MAX = 16;

export function readName(): string {
  try {
    return (localStorage.getItem(NAME_KEY) ?? '').trim().slice(0, NAME_MAX);
  } catch {
    return '';
  }
}

export function writeName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, NAME_MAX));
  } catch {
    // ignore
  }
}
