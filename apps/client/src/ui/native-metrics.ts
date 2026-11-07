import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { isPxPerMm } from './device-metrics.js';

/** Native plugin in apps/client/android (`DeviceMetrics.get()`). */
interface DeviceMetricsPlugin {
  get(): Promise<unknown>;
}

let plugin: DeviceMetricsPlugin | null = null;
let detection: Promise<number | null> | null = null;
let detected: number | null | undefined;

/** Reads `cssPxPerMm` from the plugin result, or null if it is missing or out of range. */
export function pxPerMmFromNative(result: unknown): number | null {
  if (typeof result !== 'object' || result === null) return null;
  const v = (result as { cssPxPerMm?: unknown }).cssPxPerMm;
  return isPxPerMm(v) ? v : null;
}

/** CSS px per mm from Android DisplayMetrics, asked once per page. Resolves null on the web or on failure. */
export function detectNativePxPerMm(): Promise<number | null> {
  detection ??= (async () => {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      plugin ??= registerPlugin<DeviceMetricsPlugin>('DeviceMetrics');
      return pxPerMmFromNative(await plugin.get());
    } catch {
      return null;
    }
  })().then((v) => {
    detected = v;
    return v;
  });
  return detection;
}

/** `undefined` while detection is running, then the detected value or null. */
export function useNativePxPerMm(): number | null | undefined {
  const [value, setValue] = useState<number | null | undefined>(detected);
  useEffect(() => {
    let live = true;
    void detectNativePxPerMm().then((v) => {
      if (live) setValue(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return value;
}
