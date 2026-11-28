import type { DetectorLike, JsQrFn, Pixels, ScannerDeps, StreamLike, VideoLike } from './qr-scanner.js';

/** The Shape Detection API is not in TypeScript's DOM lib yet. */
interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): { detect(source: unknown): Promise<Array<{ rawValue: string }>> };
  getSupportedFormats?: () => Promise<string[]>;
}

async function createDetector(): Promise<DetectorLike | null> {
  const BD = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!BD) return null;
  const formats = BD.getSupportedFormats ? await BD.getSupportedFormats() : ['qr_code'];
  if (!formats.includes('qr_code')) return null;
  const d = new BD({ formats: ['qr_code'] });
  return { detect: (source: VideoLike) => d.detect(source) };
}

/** jsQR is lazy-loaded (its own chunk): only browsers without BarcodeDetector download it. */
async function loadJsQr(): Promise<JsQrFn> {
  const mod: { default: unknown } = await import('jsqr');
  const fn = typeof mod.default === 'function' ? mod.default : (mod.default as { default?: unknown } | null)?.default;
  if (typeof fn !== 'function') throw new Error('jsQR did not load');
  return fn as JsQrFn;
}

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;

function readPixels(video: VideoLike, maxSide: number): Pixels | null {
  const v = video as HTMLVideoElement;
  const vw = v.videoWidth;
  const vh = v.videoHeight;
  if (!vw || !vh || v.readyState < 2) return null;
  const scale = Math.min(1, maxSide / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));
  canvas ??= document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx ??= canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(v, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** The browser's camera, BarcodeDetector, jsQR and page visibility. */
export function browserScannerDeps(): ScannerDeps {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  const getUserMedia = md && typeof md.getUserMedia === 'function' ? (c: MediaStreamConstraints): Promise<StreamLike> => md.getUserMedia(c) : undefined;
  return {
    getUserMedia,
    secureContext: typeof window !== 'undefined' && window.isSecureContext,
    createDetector,
    loadJsQr,
    readPixels,
    visibility: document,
  };
}
