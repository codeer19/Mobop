import { DEVICE_LIMITS } from '@mobop/protocol';
import type { DeviceMetrics } from '../net/contract.js';

export const PX_PER_MM_KEY = 'mobop.pxPerMm';
/** Typical phone at 390 CSS px across a ~70 mm screen. */
export const DEFAULT_PX_PER_MM = 5.6;
/** Calibration slider range (CSS px per mm). */
export const PX_PER_MM_RANGE = { min: 3, max: 10 } as const;
/** ISO/IEC 7810 ID-1 card width (bank card). Wider than most phone screens (about 70 mm). */
export const CARD_WIDTH_MM = 85.6;
/** ID-1 card short side: the calibration bar uses it so it fits across a portrait phone. */
export const CARD_SHORT_MM = 53.98;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readPxPerMm(store: Store | null): number {
  return readStoredPxPerMm(store) ?? DEFAULT_PX_PER_MM;
}

/** The manual calibration, or null when the user never moved the slider. */
export function readStoredPxPerMm(store: Store | null): number | null {
  try {
    const v = Number.parseFloat(store?.getItem(PX_PER_MM_KEY) ?? '');
    if (isPxPerMm(v)) return v;
  } catch {
    // storage unavailable
  }
  return null;
}

export function isPxPerMm(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= PX_PER_MM_RANGE.min && v <= PX_PER_MM_RANGE.max;
}

/** Manual calibration wins, then the native DisplayMetrics value, then the 5.6 default. */
export function effectivePxPerMm(manual: number | null, detected: number | null): number {
  return manual ?? detected ?? DEFAULT_PX_PER_MM;
}

export function writePxPerMm(store: Store | null, v: number): void {
  try {
    store?.setItem(PX_PER_MM_KEY, String(v));
  } catch {
    // ignore
  }
}

/** Forgets the manual calibration ("Use detected"), so the native value applies again. */
export function clearPxPerMm(store: Pick<Storage, 'removeItem'> | null): void {
  try {
    store?.removeItem(PX_PER_MM_KEY);
  } catch {
    // ignore
  }
}

/** "Use detected" is offered only when a native value exists and the slider overrides it. */
export function canUseDetected(manual: number | null, detected: number | null): boolean {
  return manual !== null && detected !== null;
}

/**
 * Physical screen size from the viewport: widthMm = innerWidth / pxPerMm, heightMm = innerHeight / pxPerMm.
 * Clamped to the protocol's sane ranges so a desktop window never gets the device message rejected.
 */
export function computeMetrics(innerWidth: number, innerHeight: number, pxPerMm: number): DeviceMetrics {
  const L = DEVICE_LIMITS;
  const p = clamp(pxPerMm, L.pxPerMm.min, L.pxPerMm.max);
  return {
    widthMm: round2(clamp(innerWidth / p, L.widthMm.min, L.widthMm.max)),
    heightMm: round2(clamp(innerHeight / p, L.heightMm.min, L.heightMm.max)),
    pxPerMm: p,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
