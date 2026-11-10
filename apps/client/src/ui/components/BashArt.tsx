import type { CSSProperties } from 'react';
import type { CarColour } from '@mobop/bash-sim';
import { BUMPER_BASH_META as META, bumperBashAssets as A } from '../../assets/bumper-bash/manifest.js';
import { COLOUR_KEY, colourName } from '../../game/bash-view.js';

const chipOf = (c: CarColour, out: boolean) => A[`chip${COLOUR_KEY[c]}${out ? 'Out' : ''}` as const].url;
const heartOf = (c: CarColour) => A[`heart${COLOUR_KEY[c]}` as const].url;
export const bannerOf = (c: CarColour) => A[`banner${COLOUR_KEY[c]}` as const].url;
const atlasOf = (c: CarColour) => A[`atlas${COLOUR_KEY[c]}` as const].url;

/** The driver head in its car-colour ring (approved chips), greyed with a cross when the car is out. */
export function CarChip({ colour, size, out = false, style }: { colour: CarColour; size: number; out?: boolean; style?: CSSProperties }) {
  return <img className="bash-chip" src={chipOf(colour, out)} alt="" width={size} height={size} style={style} draggable={false} />;
}

/** Hearts: lives left in the car colour, lost ones grey. */
export function Hearts({ colour, lives, max, size }: { colour: CarColour; lives: number; max: number; size: number }) {
  return (
    <span className="bash-hearts" aria-label={`${lives} of ${max} lives`}>
      {Array.from({ length: max }, (_, i) => (
        <img key={i} src={i < lives ? heartOf(colour) : A.heartLost.url} alt="" width={size} height={size} draggable={false} />
      ))}
    </span>
  );
}

/** RED / BLUE / GREEN / ORANGE pill in the car colour (lobby). */
export function ColourPill({ colour }: { colour: CarColour }) {
  return <span className={`car-pill car-pill--${colour}`}>{colourName(colour)}</span>;
}

/** One animation of a car atlas as a CSS sprite (results: the winner's victory loop). */
export function CarAnimSprite({ colour, size, anim = 'victory' }: { colour: CarColour; size: number; anim?: keyof typeof META.car.anims }) {
  const m = META.car.anims[anim];
  const row = Math.floor(m.atlasFrames[0] / META.car.atlasGrid.columns);
  const style = {
    '--cell': `${size}px`,
    '--row': String(row),
    '--frames': String(m.frames),
    '--dur': `${(m.frames / m.fps).toFixed(3)}s`,
    backgroundImage: `url("${atlasOf(colour)}")`,
    animationTimingFunction: `steps(${m.frames})`,
  } as CSSProperties;
  return <span className="car-sprite" style={style} role="img" aria-label={`${colourName(colour)} car`} />;
}

/** A looping FX sheet (confetti burst) as a CSS sprite. */
export function FxSprite({ size, url, frames, fps, delay = 0 }: { size: number; url: string; frames: number; fps: number; delay?: number }) {
  const style = {
    '--cell': `${size}px`,
    '--frames': String(frames),
    '--dur': `${(frames / fps).toFixed(3)}s`,
    backgroundImage: `url("${url}")`,
    animationTimingFunction: `steps(${frames})`,
    animationDelay: `${delay}s`,
  } as CSSProperties;
  return <span className="fx-sprite" style={style} aria-hidden />;
}
