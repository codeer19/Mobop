import { useLayoutEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { BashFrame, BashStateSource, BashTimedEvent } from '../net/contract.js';
import { COLOR } from '../ui/tokens.js';
import { mountBashCanvas } from './bash-canvas-mount.js';
import { BashScene } from './bash-scene.js';
import { browserMountDeps } from './phaser-mount.js';
import './game-canvas.css';

export interface BashCanvasProps {
  source: BashStateSource;
  onEvent?: (e: BashTimedEvent) => void;
  /** Called every rendered frame with the frame the scene drew (keep it in a ref; never setState here). */
  onFrame?: (f: BashFrame | null) => void;
}

/** The Bumper Bash Phaser mount: one Phaser.Game per mounted source, destroyed on unmount. */
export function BashCanvas({ source, onEvent, onFrame }: BashCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  // A layout effect: its cleanup runs before React removes the host from the DOM. With useEffect the cleanup
  // runs after the removal, so Phaser could still step once with a detached (0 x 0) parent and resize WebGL to
  // 0 ('Framebuffer status: Incomplete Attachment', seen in the --bash screenshot run at the results screen).
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountBashCanvas(
      host,
      { source, onEvent: (e) => onEventRef.current?.(e), onFrame: (f) => onFrameRef.current?.(f) },
      (inner, cb) =>
        new Phaser.Game({
          type: Phaser.AUTO,
          parent: inner as unknown as HTMLElement,
          backgroundColor: COLOR.grape900,
          scale: { mode: Phaser.Scale.RESIZE },
          banner: false,
          audio: { noAudio: true },
          input: { activePointers: 3 },
          render: { antialias: true, roundPixels: false },
          scene: [new BashScene(cb)],
        }),
      browserMountDeps(),
    );
  }, [source]);

  return <div ref={hostRef} className="game-canvas game-canvas--bash" />;
}
