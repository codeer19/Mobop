import { DEVICE_LIMITS } from '@mobop/protocol';
import type { DeviceMetrics } from '../net/contract.js';

export const PX_PER_MM_KEY = 'mobop.pxPerMm';
/** Typical phone at 390 CSS px across a ~70 mm screen. */
export const DEFAULT_PX_PER_MM = 5.6;
/** Calibration slider range (CSS px per mm). */
export const PX_PER_MM_RANGE = { min: 3, max: 10 } as const;
/** ISO/IEC 7810 ID-1 card width (bank card). */
export const CARD_WIDTH_MM = 85.6;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readPxPerMm(store: Store | null): number {
  try {
    const v = Number.parseFloat(store?.getItem(PX_PER_MM_KEY) ?? '');
    if (Number.isFinite(v) && v >= PX_PER_MM_RANGE.min && v <= PX_PER_MM_RANGE.max) return v;
  } catch {
    // storage unavailable
  }
  return DEFAULT_PX_PER_MM;
}

export function writePxPerMm(store: Store | null, v: number): void {
  try {
    store?.setItem(PX_PER_MM_KEY, String(v));
  } catch {
    // ignore
  }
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
