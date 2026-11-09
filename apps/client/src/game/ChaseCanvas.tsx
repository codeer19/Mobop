import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { ChaseFrame, ChaseStateSource, ChaseTimedEvent } from '../net/contract.js';
import { COLOR } from '../ui/tokens.js';
import { mountChaseCanvas } from './chase-canvas-mount.js';
import { ChaseScene } from './chase-scene.js';
import { browserMountDeps } from './phaser-mount.js';
import './game-canvas.css';

export interface ChaseCanvasProps {
  source: ChaseStateSource;
  onEvent?: (e: ChaseTimedEvent) => void;
  /** Called every rendered frame with the frame the scene drew (keep it in a ref; never setState here). */
  onFrame?: (f: ChaseFrame | null) => void;
}

/** The Ghost Chase Phaser mount: one Phaser.Game per mounted source, destroyed on unmount. */
export function ChaseCanvas({ source, onEvent, onFrame }: ChaseCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountChaseCanvas(
      host,
      { source, onEvent: (e) => onEventRef.current?.(e), onFrame: (f) => onFrameRef.current?.(f) },
      (inner, cb) =>
        new Phaser.Game({
          type: Phaser.AUTO,
          parent: inner as unknown as HTMLElement,
          backgroundColor: COLOR.grape700,
          scale: { mode: Phaser.Scale.RESIZE },
          banner: false,
          audio: { noAudio: true },
          input: { activePointers: 3 },
          render: { antialias: true, roundPixels: false },
          scene: [new ChaseScene(cb)],
        }),
      browserMountDeps(),
    );
  }, [source]);

  return <div ref={hostRef} className="game-canvas game-canvas--chase" />;
}
