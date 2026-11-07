import type { PlayPrompt as PlayPromptKind } from '../../game/play-state.js';
import { SCREEN } from '../tokens.js';
import { Title } from './Layout.js';

const W = SCREEN.width;

export interface PlayPromptProps {
  kind: PlayPromptKind;
  /** y of the court floor surface in the 390-wide HUD frame. */
  floorY: number;
}

/**
 * On-court prompts, drawn in the HUD frame like the countdown numbers (Lilita One, cream fill,
 * ink outline and drop). TAP! sits in the floor band, bottom-centre, so it never covers a falling
 * Bloop; the serve prompts sit in the empty sky below the serve point.
 */
export function PlayPrompt({ kind, floorY }: PlayPromptProps) {
  if (!kind) return null;
  if (kind === 'tap') {
    return (
      <div className="play-prompt play-prompt--bounce" data-testid="prompt-tap">
        <Title x={W / 2} y={floorY + 52} size={40} outline={5} drop={3}>
          TAP!
        </Title>
      </div>
    );
  }
  // Between the parked Bloop (serve point, 25% of the court height) and the top of the net.
  const y = Math.round(floorY * 0.45);
  if (kind === 'serve') {
    return (
      <div className="play-prompt play-prompt--bounce" data-testid="prompt-serve">
        <Title x={W / 2} y={y} size={34} outline={5} drop={3}>
          YOUR SERVE — TAP!
        </Title>
      </div>
    );
  }
  if (kind === 'serveTeam') {
    return (
      <div className="play-prompt" data-testid="prompt-serve-team">
        <Title x={W / 2} y={y} size={34} outline={5} drop={3}>
          YOUR SERVE
        </Title>
      </div>
    );
  }
  return (
    <div className="play-prompt" data-testid="prompt-wait-serve">
      <Title x={W / 2} y={y} size={22} outline={4} drop={2}>
        WAITING FOR SERVE
      </Title>
    </div>
  );
}
