import type { CSSProperties } from 'react';
import type { CardModel } from '../../games/catalog.js';
import { Button } from './Button.js';
import { Box, Title } from './Layout.js';
import { Panel } from './Surfaces.js';
import { DisplayText } from './Text.js';

/** Card size at 1x, lip included (approved ui/cards/game-card-*.png: 354 x 242). */
export const CARD_W = 354;
export const CARD_H = 242;
const LIP = 6;
/** Children of a Panel are placed inside its 3 px outline. */
const IN = 3;

export interface GameCardProps {
  card: CardModel;
  onPlay: () => void;
  /** PLAY is disabled (a stored seat is being reclaimed). */
  disabled?: boolean;
  style?: CSSProperties;
}

/**
 * Arcade game card (approved game-card mocks): cream panel, the game's card art with a player-count chip,
 * name, one-line description and PLAY. A coming-soon card is a dashed, non-playable placeholder.
 */
export function GameCard({ card, onPlay, disabled, style }: GameCardProps) {
  if (!card.playable) return <ComingSoonCard card={card} {...(style ? { style } : {})} />;
  return (
    <div className="game-card" style={{ width: CARD_W, height: CARD_H, ...style }} data-testid={card.cardTestId}>
      <Panel style={{ position: 'absolute', left: 0, top: 0, width: CARD_W, height: CARD_H - LIP }} radius={26}>
        <Box x={14 - IN} y={14 - IN} w={326} h={128} className="game-card__art">
          {card.cardArt ? <img className="art" src={card.cardArt} alt="" /> : null}
          <span className="game-card__chip">{card.players}</span>
        </Box>
        <span className="game-card__title" style={{ left: 18 - IN, top: 181 - IN - 0.82 * 30 }}>
          <DisplayText size={30} fill="grape-500" outline={3.6} drop={2.4}>
            {card.name.toUpperCase()}
          </DisplayText>
        </span>
        <span className="game-card__desc" style={{ left: 18 - IN, top: 186 - IN }}>
          {card.description}
        </span>
        <Box x={239 - IN} y={150 - IN} w={100}>
          <Button icon="play" height={58} fontSize={26} onClick={onPlay} disabled={disabled} testId={card.playTestId}>
            {card.playLabel}
          </Button>
        </Box>
      </Panel>
    </div>
  );
}

function ComingSoonCard({ card, style }: { card: CardModel; style?: CSSProperties }) {
  return (
    <div className="game-card game-card--soon" style={{ width: CARD_W, height: CARD_H - LIP, ...style }} data-testid={card.cardTestId} aria-disabled="true">
      <div className="game-card__placeholder">
        <span className="game-card__dot" style={{ left: 79, top: 42 }} />
        <span className="game-card__dot" style={{ left: 203, top: 42 }} />
        <span className="game-card__q">
          <DisplayText size={34} fill="lilac-100" outline={4} drop={2.5}>
            ?
          </DisplayText>
        </span>
      </div>
      <Title x={18 - IN} y={181 - IN} size={30} anchor="start" fill="lilac-100" outline={3.6} drop={2.4}>
        {card.name.toUpperCase()}
      </Title>
      <span className="game-card__desc game-card__desc--soon" style={{ left: 18 - IN, top: 186 - IN }}>
        {card.description}
      </span>
      <span className="game-card__soon">SOON</span>
    </div>
  );
}
