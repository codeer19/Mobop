import type { ReactNode } from 'react';
import { ASSETS } from '../../assets/manifest.js';
import { Button, IconButton } from '../components/Button.js';
import { Box } from '../components/Layout.js';
import { Stage } from '../components/Stage.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;

export interface MenuScreenProps {
  onPlay: () => void;
  /** A stored seat is being reclaimed at app start: PLAY is disabled and says so. */
  rejoining?: boolean;
  onSettings: () => void;
  onHowTo: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  /** Sheets drawn over the menu inside the design frame. */
  children?: ReactNode;
  overlay?: ReactNode;
}

/** Approved screen 01: wordmark, Slime Volley logo, Bloop with Pip and Splash, PLAY, three round buttons. */
export function MenuScreen({ onPlay, rejoining = false, onSettings, onHowTo, soundOn, onToggleSound, children, overlay }: MenuScreenProps) {
  const c = ASSETS.characters;
  return (
    <Stage background={ASSETS.ui.menuBackground.url} backdrop="var(--grape-900)" testId="screen-menu" overlay={overlay}>
      <Box x={W / 2 - 78} y={58} w={156}>
        <img className="art" src={ASSETS.brand.wordmark.url} alt="MOBOP" />
      </Box>
      <Box x={W / 2 - 172} y={104} w={344}>
        <img className="art" src={ASSETS.brand.slimeVolleyLogo.url} alt="Slime Volley" />
      </Box>
      <Box x={-16} y={446} w={160}>
        <img className="art" src={c.pip.url} alt="" />
      </Box>
      <Box x={242} y={434} w={168}>
        <img className="art" src={c.splash.url} alt="" />
      </Box>
      <Box x={82} y={374} w={231}>
        <img className="art" src={c.bloopMain.url} alt="Bloop" />
      </Box>
      <Box x={36} y={650} w={W - 72}>
        <Button icon="play" height={72} fontSize={rejoining ? 28 : 34} onClick={onPlay} disabled={rejoining} testId="btn-play">
          {rejoining ? 'REJOINING…' : 'PLAY'}
        </Button>
      </Box>
      <Box x={64 - 28} y={746}>
        <IconButton icon="gear" ariaLabel="Settings" label="Settings" onClick={onSettings} />
      </Box>
      <Box x={W / 2 - 28} y={746} style={soundOn ? undefined : { opacity: 0.6 }}>
        <IconButton icon="sound" ariaLabel={soundOn ? 'Sound on' : 'Sound off'} label="Sound" onClick={onToggleSound} />
      </Box>
      <Box x={W - 64 - 28} y={746}>
        <IconButton icon="hand" ariaLabel="How to play" label="How to play" onClick={onHowTo} />
      </Box>
      {children}
    </Stage>
  );
}
