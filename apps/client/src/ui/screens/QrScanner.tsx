import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Sheet } from '../components/Sheet.js';
import type { JoinQr } from '../join-qr.js';
import { createQrScanner, type ScanError, type ScanState, type ScannerDeps } from '../qr-scanner.js';
import { browserScannerDeps } from '../qr-scanner-dom.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
/** Sheet top: the "Enter code instead" link (56 px target) ends at 230 + 572 = 802, above the 34 px safe area. */
const TOP = 230;
const FRAME = 280;
const FRAME_X = (W - FRAME) / 2;
const FRAME_Y = 112;

/** Corner-bracket viewfinder: chunky cream strokes with an ink outline, drawn over the camera preview. */
function Viewfinder() {
  const a = 44; // inset of the bracket corner
  const l = 40; // arm length
  const r = 16; // corner radius
  const b = FRAME - a;
  const d = [
    `M${a} ${a + l}V${a + r}Q${a} ${a} ${a + r} ${a}H${a + l}`,
    `M${b - l} ${a}H${b - r}Q${b} ${a} ${b} ${a + r}V${a + l}`,
    `M${b} ${b - l}V${b - r}Q${b} ${b} ${b - r} ${b}H${b - l}`,
    `M${a + l} ${b}H${a + r}Q${a} ${b} ${a} ${b - r}V${b - l}`,
  ].join('');
  return (
    <svg className="scan-frame__finder" width={FRAME} height={FRAME} viewBox={`0 0 ${FRAME} ${FRAME}`} aria-hidden="true">
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="var(--cream-50)" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface QrScannerProps {
  /** A MOBOP room QR was read; the camera is already off. */
  onResult: (r: JoinQr) => void;
  /** The camera could not start: the caller falls back to code entry. */
  onError: (e: ScanError) => void;
  onCancel: () => void;
  onEnterCode: () => void;
  /** Test seam; the browser camera, BarcodeDetector and jsQR by default. */
  deps?: ScannerDeps;
}

/** QR scanner sheet: camera preview in a rounded ink frame, viewfinder brackets, CANCEL and a code-entry link. */
export function QrScanner({ onResult, onError, onCancel, onEnterCode, deps }: QrScannerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>({ phase: 'starting', hint: false, error: null, decoder: null });
  const handlers = useRef({ onResult, onError });
  handlers.current = { onResult, onError };

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const scanner = createQrScanner(el, deps ?? browserScannerDeps(), {
      onState: (s) => {
        setState(s);
        if (s.phase === 'error' && s.error) handlers.current.onError(s.error);
      },
      onResult: (r) => handlers.current.onResult(r),
    });
    scanner.start();
    return () => scanner.stop();
    // One scanner per mounted sheet; `deps` is a test seam and never changes.
  }, []);

  const status = state.phase === 'starting' ? 'Starting camera…' : state.phase === 'paused' ? 'Camera paused' : null;
  return (
    <Sheet top={TOP} onDismiss={onCancel} testId="sheet-scan">
      <Title x={28} y={64} size={30} anchor="start" fill="grape-500" outline={0} drop={0}>
        Scan to join
      </Title>
      <UiText x={28} y={92} size={15} opacity={0.75}>
        Point your camera at the room's QR code.
      </UiText>
      <Box x={FRAME_X} y={FRAME_Y} w={FRAME} h={FRAME} className="scan-frame" testId="scan-frame">
        <video ref={video} className="scan-frame__video" muted playsInline autoPlay aria-label="Camera preview" />
        <Viewfinder />
        {status ? (
          <UiText x={FRAME / 2} y={FRAME / 2 + 6} size={17} weight={900} color="cream-50" anchor="middle">
            {status}
          </UiText>
        ) : null}
      </Box>
      <div aria-live="polite">
        {state.hint ? (
          <UiText x={W / 2} y={FRAME_Y + FRAME + 30} size={15} weight={900} color="grape-500" anchor="middle" testId="scan-hint">
            That's not a MOBOP room code
          </UiText>
        ) : null}
      </div>
      <Box x={28} y={440} w={W - 56}>
        <Button kind="secondary" onClick={onCancel} testId="btn-scan-cancel">
          CANCEL
        </Button>
      </Box>
      <button type="button" className="text-btn" style={{ left: '50%', transform: 'translateX(-50%)', top: 516 }} onClick={onEnterCode} data-testid="btn-scan-code">
        Enter code instead
      </button>
    </Sheet>
  );
}
