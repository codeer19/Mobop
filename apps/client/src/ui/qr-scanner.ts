import { parseJoinQr, type JoinQr } from './join-qr.js';

/**
 * Camera QR scanner without React or DOM globals: every browser API comes in through `ScannerDeps`
 * (real ones in `qr-scanner-dom.ts`, fakes in tests). It owns the camera stream and guarantees that every
 * track is stopped on `stop()`, on a successful scan and while the page is hidden.
 */

export interface TrackLike {
  stop(): void;
}
export interface StreamLike {
  getTracks(): TrackLike[];
}
/** The <video> element the preview plays in (the stream is assigned to `srcObject`). */
export interface VideoLike {
  srcObject: unknown;
  play(): Promise<void> | void;
}
export interface DetectorLike {
  detect(source: VideoLike): Promise<ReadonlyArray<{ rawValue: string }>>;
}
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export type JsQrFn = (data: Uint8ClampedArray, width: number, height: number, options?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' }) => { data: string } | null;
export interface VisibilityLike {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface ScannerDeps {
  /** `navigator.mediaDevices.getUserMedia`, or undefined when the page cannot use the camera. */
  getUserMedia: ((constraints: MediaStreamConstraints) => Promise<StreamLike>) | undefined;
  /** True when the page is a secure context (decides "insecure" vs "no camera" when getUserMedia is missing). */
  secureContext?: boolean;
  /** Native `BarcodeDetector` for QR codes, or null when the browser has none. */
  createDetector: () => Promise<DetectorLike | null>;
  /** jsQR, loaded only when the native detector is missing or fails. */
  loadJsQr: () => Promise<JsQrFn>;
  /** The current video frame, downscaled so its longer side is at most `maxSide`; null before the first frame. */
  readPixels: (video: VideoLike, maxSide: number) => Pixels | null;
  visibility?: VisibilityLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export type ScanError = 'denied' | 'no_camera' | 'insecure' | 'failed';
export type ScanPhase = 'starting' | 'scanning' | 'paused' | 'error' | 'done' | 'stopped';
export interface ScanState {
  phase: ScanPhase;
  /** A QR was seen that is not a MOBOP room code (shown for about 2.5 s, scanning continues). */
  hint: boolean;
  error: ScanError | null;
  /** Which decoder runs: the native BarcodeDetector or the jsQR fallback (null until the camera runs). */
  decoder: 'native' | 'jsqr' | null;
}

export interface ScannerCallbacks {
  onState?: (s: ScanState) => void;
  /** A valid room QR was read. The camera is already released. */
  onResult: (r: JoinQr) => void;
}

/** About 9 decodes per second. */
export const SCAN_INTERVAL_MS = 110;
/** jsQR works on a frame downscaled to this longer side (px). */
export const SCAN_MAX_SIDE = 480;
/** The "not a MOBOP code" hint stays this many scan ticks (~2.5 s) after the last wrong QR. */
const HINT_TICKS = 23;

export const CAMERA_CONSTRAINTS: MediaStreamConstraints = { video: { facingMode: 'environment' }, audio: false };

/** getUserMedia rejection → what to tell the player. */
export function scanErrorOf(e: unknown): ScanError {
  const name = typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'no_camera';
  return 'failed';
}

export const SCAN_ERROR_TEXT: Record<ScanError, string> = {
  denied: 'Camera access is blocked. Type the code instead.',
  no_camera: 'No camera found. Type the code instead.',
  insecure: 'The camera needs a secure (https) page. Type the code instead.',
  failed: "The camera didn't start. Type the code instead.",
};

export interface QrScanner {
  /** Opens the camera and starts decoding (no-op while running, after a result or after stop). */
  start(): void;
  /** Releases the camera for good. Safe to call more than once. */
  stop(): void;
  getState(): ScanState;
}

export function createQrScanner(video: VideoLike, deps: ScannerDeps, cb: ScannerCallbacks): QrScanner {
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let state: ScanState = { phase: 'stopped', hint: false, error: null, decoder: null };
  let closed = false;
  let done = false;
  let running = false;
  /** Bumped on every release: async steps of an older run see the mismatch and back out. */
  let generation = 0;
  let stream: StreamLike | null = null;
  let timer: unknown = null;
  let detector: DetectorLike | null | undefined;
  let jsqr: JsQrFn | null = null;
  let hintLeft = 0;

  const emit = (patch: Partial<ScanState>) => {
    state = { ...state, ...patch };
    cb.onState?.(state);
  };

  const stopTracks = (s: StreamLike) => {
    for (const t of s.getTracks()) {
      try {
        t.stop();
      } catch {
        // already ended
      }
    }
  };

  /** Stops the decode loop and every camera track. */
  const release = () => {
    generation++;
    running = false;
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (stream) stopTracks(stream);
    stream = null;
    video.srcObject = null;
  };

  const onVisibility = () => {
    if (!deps.visibility || closed || done) return;
    if (deps.visibility.visibilityState === 'hidden') {
      if (running || stream) {
        release();
        emit({ phase: 'paused', hint: false });
      }
    } else if (!running) start();
  };

  async function decode(): Promise<string[]> {
    if (detector) {
      try {
        return (await detector.detect(video)).map((r) => r.rawValue);
      } catch {
        detector = null; // e.g. no frame yet on some engines, or a broken implementation: use jsQR from now on
        emit({ decoder: 'jsqr' });
      }
    }
    jsqr ??= await deps.loadJsQr();
    const px = deps.readPixels(video, SCAN_MAX_SIDE);
    if (!px) return [];
    const r = jsqr(px.data, px.width, px.height, { inversionAttempts: 'dontInvert' });
    return r ? [r.data] : [];
  }

  const schedule = (gen: number) => {
    timer = setTimer(() => {
      timer = null;
      void tick(gen);
    }, SCAN_INTERVAL_MS);
  };

  async function tick(gen: number): Promise<void> {
    let texts: string[];
    try {
      texts = await decode();
    } catch {
      if (gen !== generation) return;
      if (!detector && !jsqr) {
        // jsQR could not be loaded (offline chunk): no way to decode, so give up like a camera error.
        release();
        emit({ phase: 'error', error: 'failed', hint: false });
        return;
      }
      texts = [];
    }
    if (gen !== generation) return;
    for (const t of texts) {
      const r = parseJoinQr(t);
      if (r) {
        done = true;
        release();
        deps.visibility?.removeEventListener('visibilitychange', onVisibility);
        emit({ phase: 'done', hint: false });
        cb.onResult(r);
        return;
      }
    }
    if (texts.length > 0) {
      hintLeft = HINT_TICKS;
      if (!state.hint) emit({ hint: true });
    } else if (hintLeft > 0 && --hintLeft === 0) emit({ hint: false });
    schedule(gen);
  }

  async function run(gen: number): Promise<void> {
    if (!deps.getUserMedia) {
      emit({ phase: 'error', error: deps.secureContext === true ? 'no_camera' : 'insecure' });
      running = false;
      return;
    }
    let s: StreamLike;
    try {
      s = await deps.getUserMedia(CAMERA_CONSTRAINTS);
    } catch (e) {
      if (gen !== generation) return;
      running = false;
      emit({ phase: 'error', error: scanErrorOf(e) });
      return;
    }
    // Closed (or hidden) while the permission prompt was up: this late stream must not keep the camera on.
    if (gen !== generation) {
      stopTracks(s);
      return;
    }
    stream = s;
    video.srcObject = s;
    try {
      await video.play();
    } catch {
      // muted + playsinline autoplays; a rejected play() still delivers frames on most engines
    }
    if (gen !== generation) return;
    if (detector === undefined) {
      detector = await deps.createDetector().catch(() => null);
      if (gen !== generation) return;
    }
    emit({ phase: 'scanning', decoder: detector ? 'native' : 'jsqr' });
    schedule(gen);
  }

  function start(): void {
    if (closed || done || running) return;
    running = true;
    emit({ phase: 'starting', error: null, hint: false });
    void run(generation);
  }

  deps.visibility?.addEventListener('visibilitychange', onVisibility);

  return {
    start,
    stop() {
      if (closed) return;
      closed = true;
      release();
      deps.visibility?.removeEventListener('visibilitychange', onVisibility);
      if (!done) emit({ phase: 'stopped', hint: false });
    },
    getState: () => state,
  };
}
