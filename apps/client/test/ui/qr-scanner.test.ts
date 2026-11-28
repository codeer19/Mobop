import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_CONSTRAINTS, SCAN_INTERVAL_MS, createQrScanner, scanErrorOf, type DetectorLike, type JsQrFn, type ScanState, type ScannerDeps, type VideoLike } from '../../src/ui/qr-scanner.js';

const LINK = 'https://mobop.vercel.app/?join=KZPW&server=https%3A%2F%2Fmobop-server.example.net';

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}
class FakeStream {
  readonly tracks = [new FakeTrack(), new FakeTrack()];
  getTracks() {
    return this.tracks;
  }
  get allStopped() {
    return this.tracks.every((t) => t.stopped);
  }
}
class FakeVideo implements VideoLike {
  srcObject: unknown = null;
  play = vi.fn(async () => {});
}
class FakeVisibility {
  visibilityState = 'visible';
  private ls = new Set<() => void>();
  addEventListener(_t: 'visibilitychange', l: () => void) {
    this.ls.add(l);
  }
  removeEventListener(_t: 'visibilitychange', l: () => void) {
    this.ls.delete(l);
  }
  set(v: 'visible' | 'hidden') {
    this.visibilityState = v;
    for (const l of [...this.ls]) l();
  }
  get listeners() {
    return this.ls.size;
  }
}

/** A queue of decoded texts: each scan tick takes the next entry ([] = nothing in view). */
function harness(opts: { native?: boolean; frames?: string[][]; gum?: ScannerDeps['getUserMedia'] | 'none'; secure?: boolean } = {}) {
  const streams: FakeStream[] = [];
  const frames = [...(opts.frames ?? [])];
  const next = () => frames.shift() ?? [];
  const detect = vi.fn(async () => next().map((rawValue) => ({ rawValue })));
  const detector: DetectorLike = { detect };
  const jsqr = vi.fn<JsQrFn>(() => {
    const t = next()[0];
    return t === undefined ? null : { data: t };
  });
  const loadJsQr = vi.fn(async () => jsqr);
  const readPixels = vi.fn(() => ({ data: new Uint8ClampedArray(4 * 4 * 4), width: 4, height: 4 }));
  const visibility = new FakeVisibility();
  const getUserMedia =
    opts.gum === 'none'
      ? undefined
      : (opts.gum ??
        vi.fn(async () => {
          const s = new FakeStream();
          streams.push(s);
          return s;
        }));
  const deps: ScannerDeps = {
    getUserMedia,
    ...(opts.secure !== undefined ? { secureContext: opts.secure } : {}),
    createDetector: async () => (opts.native ? detector : null),
    loadJsQr,
    readPixels,
    visibility,
  };
  const video = new FakeVideo();
  const states: ScanState[] = [];
  const onResult = vi.fn();
  const scanner = createQrScanner(video, deps, { onState: (s) => states.push(s), onResult });
  return { scanner, streams, video, visibility, detect, jsqr, loadJsQr, readPixels, onResult, states, getUserMedia };
}

/** Lets pending promises settle, then runs `n` scan ticks. */
async function ticks(n: number) {
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(SCAN_INTERVAL_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('QR scanner lifecycle', () => {
  it('asks for the back camera and plays it in the video', async () => {
    const h = harness();
    h.scanner.start();
    await ticks(0);
    expect(h.getUserMedia).toHaveBeenCalledWith(CAMERA_CONSTRAINTS);
    expect(CAMERA_CONSTRAINTS.video).toEqual({ facingMode: 'environment' });
    expect(h.video.srcObject).toBe(h.streams[0]);
    expect(h.video.play).toHaveBeenCalled();
    expect(h.scanner.getState().phase).toBe('scanning');
  });

  it('cancel (stop) stops every track and the decode loop', async () => {
    const h = harness();
    h.scanner.start();
    await ticks(2);
    h.scanner.stop();
    expect(h.streams[0]!.allStopped).toBe(true);
    expect(h.video.srcObject).toBeNull();
    expect(h.visibility.listeners).toBe(0);
    const calls = h.jsqr.mock.calls.length;
    await ticks(5);
    expect(h.jsqr.mock.calls.length).toBe(calls);
    expect(h.scanner.getState().phase).toBe('stopped');
  });

  it('unmount while the permission prompt is open: the late stream is stopped at once', async () => {
    let resolve!: (s: FakeStream) => void;
    const late = new FakeStream();
    const h = harness({ gum: () => new Promise((r) => (resolve = r)) });
    h.scanner.start();
    await ticks(0);
    h.scanner.stop();
    resolve(late);
    await ticks(3);
    expect(late.allStopped).toBe(true);
    expect(h.video.srcObject).toBeNull();
    expect(h.onResult).not.toHaveBeenCalled();
  });

  it('success stops the camera before reporting the room', async () => {
    const h = harness({ frames: [[], [LINK]] });
    let stoppedAtResult = false;
    h.onResult.mockImplementation(() => {
      stoppedAtResult = h.streams[0]!.allStopped;
    });
    h.scanner.start();
    await ticks(4);
    expect(h.onResult).toHaveBeenCalledTimes(1);
    expect(h.onResult).toHaveBeenCalledWith({ code: 'KZPW', serverUrl: 'https://mobop-server.example.net' });
    expect(stoppedAtResult).toBe(true);
    expect(h.scanner.getState().phase).toBe('done');
    expect(h.visibility.listeners).toBe(0);
    h.scanner.stop(); // unmount after success: harmless
    expect(h.scanner.getState().phase).toBe('done');
  });

  it('page hidden releases the camera; visible again reopens it', async () => {
    const h = harness();
    h.scanner.start();
    await ticks(1);
    h.visibility.set('hidden');
    expect(h.streams[0]!.allStopped).toBe(true);
    expect(h.scanner.getState().phase).toBe('paused');
    const calls = h.jsqr.mock.calls.length;
    await ticks(3);
    expect(h.jsqr.mock.calls.length).toBe(calls);
    h.visibility.set('visible');
    await ticks(1);
    expect(h.streams).toHaveLength(2);
    expect(h.streams[1]!.allStopped).toBe(false);
    expect(h.scanner.getState().phase).toBe('scanning');
    h.scanner.stop();
    expect(h.streams[1]!.allStopped).toBe(true);
  });

  it('hidden during the permission prompt: that stream is stopped too', async () => {
    let resolve!: (s: FakeStream) => void;
    const late = new FakeStream();
    const h = harness({ gum: () => new Promise((r) => (resolve = r)) });
    h.scanner.start();
    await ticks(0);
    h.visibility.set('hidden');
    resolve(late);
    await ticks(1);
    expect(late.allStopped).toBe(true);
  });
});

describe('QR scanner decoding', () => {
  it('uses the native BarcodeDetector when there is one (jsQR never loads)', async () => {
    const h = harness({ native: true, frames: [[], ['mobop://join/KZPW']] });
    h.scanner.start();
    await ticks(3);
    expect(h.detect).toHaveBeenCalledWith(h.video);
    expect(h.loadJsQr).not.toHaveBeenCalled();
    expect(h.states.some((s) => s.decoder === 'native')).toBe(true);
    expect(h.onResult).toHaveBeenCalledWith({ code: 'KZPW', serverUrl: null });
  });

  it('falls back to lazily loaded jsQR on a downscaled frame', async () => {
    const h = harness({ native: false, frames: [[], ['http://192.168.1.20:3001/?join=KZPW']] });
    h.scanner.start();
    await ticks(0);
    expect(h.loadJsQr).not.toHaveBeenCalled(); // not before the first frame
    await ticks(3);
    expect(h.loadJsQr).toHaveBeenCalledTimes(1);
    expect(h.readPixels).toHaveBeenCalledWith(h.video, 480);
    expect(h.jsqr).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 4, 4, { inversionAttempts: 'dontInvert' });
    expect(h.states.some((s) => s.decoder === 'jsqr')).toBe(true);
    expect(h.onResult).toHaveBeenCalledWith({ code: 'KZPW', serverUrl: 'http://192.168.1.20:3001' });
    expect(h.streams[0]!.allStopped).toBe(true);
  });

  it('a broken native detector switches to jsQR', async () => {
    const h = harness({ native: true, frames: [['KZPW']] });
    h.detect.mockRejectedValue(new Error('detector broke'));
    h.scanner.start();
    await ticks(2);
    expect(h.loadJsQr).toHaveBeenCalled();
    expect(h.onResult).toHaveBeenCalledWith({ code: 'KZPW', serverUrl: null });
  });

  it('decodes about 9 times a second', async () => {
    const h = harness();
    h.scanner.start();
    await ticks(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.jsqr.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(h.jsqr.mock.calls.length).toBeLessThanOrEqual(10);
    h.scanner.stop();
  });

  it('a QR that is not a room code shows the hint and keeps scanning', async () => {
    const h = harness({ frames: [['https://example.com/menu'], [], ['WIFI:S:x;;'], [], [], [LINK]] });
    h.scanner.start();
    await ticks(1);
    expect(h.scanner.getState().hint).toBe(true);
    expect(h.onResult).not.toHaveBeenCalled();
    expect(h.streams[0]!.allStopped).toBe(false);
    await ticks(5);
    expect(h.onResult).toHaveBeenCalledTimes(1);
    expect(h.onResult).toHaveBeenCalledWith({ code: 'KZPW', serverUrl: 'https://mobop-server.example.net' });
  });

  it('the hint goes away after about 2.5 s without a wrong QR', async () => {
    const h = harness({ frames: [['nope']] });
    h.scanner.start();
    await ticks(1);
    expect(h.scanner.getState().hint).toBe(true);
    await ticks(25);
    expect(h.scanner.getState().hint).toBe(false);
    expect(h.scanner.getState().phase).toBe('scanning');
    h.scanner.stop();
  });
});

describe('QR scanner errors', () => {
  const fail = (name: string) => async () => {
    throw Object.assign(new Error(name), { name });
  };

  it('maps getUserMedia rejections', () => {
    expect(scanErrorOf({ name: 'NotAllowedError' })).toBe('denied');
    expect(scanErrorOf({ name: 'SecurityError' })).toBe('denied');
    expect(scanErrorOf({ name: 'NotFoundError' })).toBe('no_camera');
    expect(scanErrorOf({ name: 'OverconstrainedError' })).toBe('no_camera');
    expect(scanErrorOf({ name: 'NotReadableError' })).toBe('failed');
    expect(scanErrorOf('weird')).toBe('failed');
  });

  it('permission denied → error state, no stream left', async () => {
    const h = harness({ gum: fail('NotAllowedError') });
    h.scanner.start();
    await ticks(1);
    expect(h.scanner.getState()).toMatchObject({ phase: 'error', error: 'denied' });
    expect(h.loadJsQr).not.toHaveBeenCalled();
  });

  it('no camera', async () => {
    const h = harness({ gum: fail('NotFoundError') });
    h.scanner.start();
    await ticks(1);
    expect(h.scanner.getState()).toMatchObject({ phase: 'error', error: 'no_camera' });
  });

  it('insecure context (no getUserMedia)', async () => {
    const h = harness({ gum: 'none', secure: false });
    h.scanner.start();
    await ticks(0);
    expect(h.scanner.getState()).toMatchObject({ phase: 'error', error: 'insecure' });
    const s = harness({ gum: 'none', secure: true });
    s.scanner.start();
    expect(s.scanner.getState()).toMatchObject({ phase: 'error', error: 'no_camera' });
  });

  it('jsQR chunk failing to load is an error and releases the camera', async () => {
    const h = harness();
    h.loadJsQr.mockRejectedValue(new Error('offline'));
    h.scanner.start();
    await ticks(2);
    expect(h.scanner.getState()).toMatchObject({ phase: 'error', error: 'failed' });
    expect(h.streams[0]!.allStopped).toBe(true);
  });
});
