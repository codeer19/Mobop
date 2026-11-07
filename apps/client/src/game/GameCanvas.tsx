import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { AvatarId } from '../assets/manifest.js';
import type { GameStateSource, TimedEvent } from '../net/contract.js';
import { CourtScene } from './court-scene.js';
import { PCOLOR } from './colors.js';
import './game-canvas.css';

export interface GameCanvasProps {
  source: GameStateSource;
  /** Avatar per player id (slime sprite sheet). */
  avatars?: Readonly<Record<string, AvatarId>>;
  onEvent?: (e: TimedEvent) => void;
}

/**
 * The single Phaser mount. React owns its lifecycle: one Phaser.Game per mounted source,
 * destroyed on unmount. The canvas is rendered at devicePixelRatio for sharpness: Phaser's RESIZE
 * mode sizes the canvas to an inner parent that is dpr times the CSS size, and the canvas is
 * shown at 1/dpr with a CSS transform (Phaser maps pointer input through the canvas bounds).
 */
export function GameCanvas({ source, avatars, onEvent }: GameCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const avatarsRef = useRef(avatars);
  avatarsRef.current = avatars;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const inner = document.createElement('div');
    inner.className = 'game-canvas__inner';
    host.style.setProperty('--inv-dpr', String(1 / dpr));
    host.appendChild(inner);
    const fit = () => {
      const r = host.getBoundingClientRect();
      inner.style.width = `${Math.round(r.width * dpr)}px`;
      inner.style.height = `${Math.round(r.height * dpr)}px`;
    };
    fit();
    const scene = new CourtScene({
      source,
      dpr,
      avatarOf: (id) => avatarsRef.current?.[id],
      onEvent: (e) => onEventRef.current?.(e),
    });
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: inner,
      backgroundColor: PCOLOR.skyTop,
      scale: { mode: Phaser.Scale.RESIZE },
      banner: false,
      // Sound is procedural Web Audio (sfx.ts), not Phaser's audio system.
      audio: { noAudio: true },
      input: { activePointers: 3 },
      render: { antialias: true, roundPixels: false },
      scene: [scene],
    });
    const ro = new ResizeObserver(() => {
      fit();
      game.scale.refresh();
    });
    ro.observe(host);
    return () => {
      ro.disconnect();
      game.destroy(true);
      inner.remove();
    };
  }, [source]);

  return <div ref={hostRef} className="game-canvas" />;
}
