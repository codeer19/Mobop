import { useSyncExternalStore } from 'react';
import { createNetClient, serverUrlFromLocation, type NetClient, type NetView } from '../net/index.js';

let client: NetClient | null = null;

/** The app's single network client (created on first use, lives as long as the page). */
export function getNetClient(): NetClient {
  client ??= createNetClient({ url: serverUrlFromLocation() });
  return client;
}

/** Room store: the immutable NetView, re-rendering on every change. */
export function useRoom(): NetView {
  return useSyncExternalStore(subscribe, getView);
}

const subscribe = (listener: () => void): (() => void) => getNetClient().subscribe(listener);
const getView = (): NetView => getNetClient().getView();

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
