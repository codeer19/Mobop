import { useState, type ReactNode } from 'react';
import { ASSETS } from '../../assets/manifest.js';
import { cardModel } from '../../games/catalog.js';
import type { GameDefinition } from '../../games/types.js';
import { IconButton } from '../components/Button.js';
import { CARD_H, CARD_W, GameCard } from '../components/GameCard.js';
import { Box, UiText } from '../components/Layout.js';
import { RaysBackdrop } from '../components/Rays.js';
import { Stage } from '../components/Stage.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
/** First card top and card pitch (approved arcade-home mock). */
export const CARDS_TOP = 196;
export const CARD_PITCH = 248;
/** The list is clipped above the bottom buttons; past this scroll offset the compact header shows. */
const LIST_BOTTOM = 748;
const COMPACT_AT = 96;
const COMPACT_CLIP = 112;

/** Height of the scrolling content: the last card can always scroll clear of the bottom buttons. */
export function homeContentHeight(cards: number): number {
  const lastBottom = CARDS_TOP + Math.max(0, cards - 1) * CARD_PITCH + CARD_H;
  return Math.max(SCREEN.height, lastBottom + (SCREEN.height - LIST_BOTTOM) + 12);
}

export interface HomeRoomChip {
  code: string;
  phones: number;
}

export interface HomeScreenProps {
  games: readonly GameDefinition[];
  onPlay: (gameId: string) => void;
  /** A stored seat is being reclaimed at app start: PLAY buttons are disabled and the chip says so. */
  rejoining?: boolean;
  /** The room this player is in, if any. */
  room?: HomeRoomChip | null;
  /** Compact header's QR button: join a room by scanning its QR code (the scanner links to code entry). */
  onJoinCode: () => void;
  onSettings: () => void;
  onHowTo: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  /** Sheets drawn over the home screen inside the design frame. */
  children?: ReactNode;
}

/**
 * Arcade home (approved arcade-home / arcade-home-scrolled mocks): MOBOP wordmark, tagline, room chip,
 * one card per registry entry, Settings / Sound / How to play. The card list scrolls when it does not fit;
 * once scrolled, a compact header with the wordmark and a join-by-code button stays on top.
 */
export function HomeScreen({ games, onPlay, rejoining = false, room, onJoinCode, onSettings, onHowTo, soundOn, onToggleSound, children }: HomeScreenProps) {
  const [compact, setCompact] = useState(false);
  const cards = games.map(cardModel);
  const chip = rejoining ? 'REJOINING ROOM…' : room ? `ROOM ${room.code} · ${room.phones} ${room.phones === 1 ? 'PHONE' : 'PHONES'}` : null;
  return (
    <Stage
      backdrop="var(--grape-500)"
      underlay={<RaysBackdrop base="var(--grape-500)" ray="var(--grape-300)" cy={120} n={18} rayOpacity={0.18} disc={{ r: W / 2, color: 'var(--grape-300)', opacity: 0.2 }} />}
      testId="screen-home"
    >
      <div
        className="home-scroll"
        style={{ clipPath: `inset(${compact ? COMPACT_CLIP : 0}px 0 ${SCREEN.height - LIST_BOTTOM}px 0)` }}
        onScroll={(e) => {
          const c = e.currentTarget.scrollTop > COMPACT_AT;
          if (c !== compact) setCompact(c);
        }}
        data-testid="home-scroll"
      >
        <div className="home-scroll__content" style={{ height: homeContentHeight(cards.length) }}>
          <Box x={W / 2 - 86} y={52} w={172}>
            <img className="art" src={ASSETS.brand.wordmark.url} alt="MOBOP" />
          </Box>
          <UiText x={W / 2} y={140} size={17} weight={900} color="cream-50" anchor="middle">
            Put your phones together. Play as one.
          </UiText>
          {chip ? (
            <span className="room-chip" data-testid="room-chip">
              <i className={`room-chip__dot${rejoining ? ' room-chip__dot--wait' : ''}`} />
              {chip}
            </span>
          ) : null}
          {cards.map((c, i) => (
            <GameCard key={c.id} card={c} onPlay={() => onPlay(c.id)} disabled={rejoining} style={{ position: 'absolute', left: (W - CARD_W) / 2, top: CARDS_TOP + i * CARD_PITCH }} />
          ))}
        </div>
      </div>
      {compact ? (
        <>
          <Box x={W / 2 - 56} y={58} w={112} className="home-compact">
            <img className="art" src={ASSETS.brand.wordmark.url} alt="MOBOP" />
          </Box>
          <Box x={W - 18 - 56} y={54}>
            <IconButton icon="qr" kind="brand" size={56} ariaLabel="Scan a room QR code" onClick={onJoinCode} testId="btn-join-code" />
          </Box>
        </>
      ) : null}
      <span className="home-bottom-band" />
      <Box x={64 - 28} y={746}>
        <IconButton icon="gear" ariaLabel="Settings" label="Settings" onClick={onSettings} testId="btn-settings" />
      </Box>
      <Box x={W / 2 - 28} y={746} style={soundOn ? undefined : { opacity: 0.6 }}>
        <IconButton icon="sound" ariaLabel={soundOn ? 'Sound on' : 'Sound off'} label="Sound" onClick={onToggleSound} testId="btn-sound" />
      </Box>
      <Box x={W - 64 - 28} y={746}>
        <IconButton icon="hand" ariaLabel="How to play" label="How to play" onClick={onHowTo} testId="btn-howto" />
      </Box>
      {children}
    </Stage>
  );
}
