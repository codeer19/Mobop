import { ghostChaseAssets } from '../../assets/ghost-chase/manifest.js';
import { formatMetres, playAgainText } from '../chase-hud-logic.js';
import { Button } from '../components/Button.js';
import { Box, UiText } from '../components/Layout.js';
import { RaysBackdrop } from '../components/Rays.js';
import { Banner, BANNER_PAD, Panel, paint } from '../components/Surfaces.js';
import { Stage } from '../components/Stage.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;

export interface ChaseOverScreenProps {
  distanceMm: number;
  /** Best finished distance in this room this session. */
  roomBestMm: number;
  /** Best distance on this phone (localStorage), this run included. */
  localBestMm: number;
  /** 1-based phone where the ghost tripped, or null if unknown. */
  phone: number | null;
  votes: number;
  voters: number;
  voted: boolean;
  online: boolean;
  onPlayAgain: () => void;
  onArcade: () => void;
}

/** Five-point star path centred on (cx, cy). */
function starD(cx: number, cy: number, r: number, inner: number): string {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : inner;
    d += `${i === 0 ? 'M' : 'L'}${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)}`;
  }
  return `${d}Z`;
}

/** The BEST star of the mock: sunny, ink outline, hard shadow tone below. 30 x 30 box. */
function BestStar() {
  return (
    <svg width={30} height={30} viewBox="0 0 30 30" aria-hidden>
      <path d={starD(15, 17, 13, 6.4)} style={paint('var(--sunny-700)', 'var(--ink)', { strokeWidth: 2.5, strokeLinejoin: 'round' })} />
      <path d={starD(15, 15, 13, 6.4)} style={paint('var(--sunny-500)', 'var(--ink)', { strokeWidth: 2.5, strokeLinejoin: 'round' })} />
    </svg>
  );
}

/** Ghost Chase game over (approved ghost-chase-game-over mock). The same numbers on every phone (latest()). */
export function ChaseOverScreen({ distanceMm, roomBestMm, localBestMm, phone, votes, voters, voted, online, onPlayAgain, onArcade }: ChaseOverScreenProps) {
  const votesText = playAgainText(votes, voters);
  return (
    <Stage
      backdrop="var(--grape-700)"
      underlay={<RaysBackdrop base="var(--grape-700)" ray="var(--grape-500)" cy={330} n={20} rayOpacity={0.3} disc={{ r: 150, color: 'var(--grape-500)', opacity: 0.35 }} />}
      testId="screen-chase-over"
    >
      <Box x={W / 2 - 146 - BANNER_PAD.x} y={88 - BANNER_PAD.top}>
        <Banner label="GAME OVER" width={292} size={42} tone="grape" />
      </Box>
      <UiText x={W / 2} y={184} size={15} weight={900} color="cream-50" anchor="middle" testId="chase-over-phone">
        {phone !== null ? `The ghost tripped on phone ${phone}` : 'The ghost tripped!'}
      </UiText>
      <Box x={W / 2 - 160} y={200} w={300}>
        <img className="art" src={ghostChaseAssets.gameOver.url} alt="The ghost is dizzy" />
      </Box>

      <Panel style={{ position: 'absolute', left: 28, top: 470, width: W - 56, height: 138 }}>
        <UiText x={52 - 31} y={506 - 473} size={13} weight={900} color="grape-500" ls={1.5}>
          DISTANCE
        </UiText>
        <span className="chase-over__big" data-testid="chase-over-distance">
          <DisplayText size={52} fill="grape-500" outline={5} drop={4}>
            {formatMetres(distanceMm)}
          </DisplayText>
          <span className="chase-over__unit">m</span>
        </span>
        <span className="chase-over__rule" />
        <Box x={268 - 31} y={505 - 473}>
          <BestStar />
        </Box>
        <UiText x={302 - 31} y={528 - 473} size={13} weight={900} color="grape-500" ls={1.5}>
          BEST
        </UiText>
        <span className="chase-over__best" data-testid="chase-over-best">
          <DisplayText size={28} fill="grape-500" outline={3.5} drop={2.5}>
            {formatMetres(roomBestMm)}
          </DisplayText>
          <span className="chase-over__unit chase-over__unit--small">m</span>
        </span>
        <UiText x={52 - 31} y={596 - 473} size={13} weight={900} color="grape-700" ls={1} testId="chase-over-local-best">
          {`THIS PHONE'S BEST · ${formatMetres(localBestMm)} m`}
        </UiText>
      </Panel>

      <Box x={28} y={640} w={W - 56}>
        <Button icon="replay" onClick={onPlayAgain} disabled={!online || voted} testId="btn-rematch">
          PLAY AGAIN
        </Button>
      </Box>
      <Box x={28} y={726} w={W - 56}>
        <Button kind="secondary" icon="home" height={56} fontSize={22} onClick={onArcade} disabled={!online} testId="btn-arcade">
          BACK TO ARCADE
        </Button>
      </Box>
      {votesText ? (
        <UiText x={W / 2} y={816} size={15} weight={900} color="lilac-300" anchor="middle" testId="rematch-votes">
          {votesText}
        </UiText>
      ) : null}
    </Stage>
  );
}
