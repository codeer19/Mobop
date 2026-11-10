import { BUMPER_BASH_META as META, bumperBashAssets as A } from '../../assets/bumper-bash/manifest.js';
import { bashPlayAgainText, type BashResults } from '../bash-hud-logic.js';
import { CarAnimSprite, CarChip, FxSprite, Hearts, bannerOf } from '../components/BashArt.js';
import { Button } from '../components/Button.js';
import { Box, UiText } from '../components/Layout.js';
import { RaysBackdrop } from '../components/Rays.js';
import { Stage } from '../components/Stage.js';
import { Banner, BANNER_PAD, Panel } from '../components/Surfaces.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const DISC = 176;
const DISC_Y = 206;
const TABLE_TOP = 410;
const ROW_TOP = 452;
const ROW_PITCH = 44;

export interface BashResultsScreenProps {
  results: BashResults;
  votes: number;
  voters: number;
  voted: boolean;
  online: boolean;
  onPlayAgain: () => void;
  onArcade: () => void;
}

/**
 * Bumper Bash results (approved bumper-bash-results mock): "<COLOUR> WINS!" in the winner's colour (or DRAW!),
 * the winner's car with the victory loop and confetti, the ranking with KOs and lives, the match time,
 * PLAY AGAIN (rematch vote) and BACK TO ARCADE. Same on every phone (built from latest()).
 */
export function BashResultsScreen({ results: r, votes, voters, voted, online, onPlayAgain, onArcade }: BashResultsScreenProps) {
  const votesText = bashPlayAgainText(votes, voters);
  const winner = r.rows[0] && r.colour ? r.rows[0] : null;
  const confetti = META.fx['confetti-burst'];
  return (
    <Stage
      backdrop="var(--grape-500)"
      underlay={<RaysBackdrop base="var(--grape-500)" ray="var(--grape-300)" cy={DISC_Y + DISC / 2} n={20} rayOpacity={0.3} disc={{ r: 150, color: 'var(--grape-300)', opacity: 0.25 }} />}
      testId="screen-bash-results"
    >
      {winner ? (
        <Box x={W / 2 - 170} y={DISC_Y + DISC / 2 - 170} w={340} h={340} style={{ pointerEvents: 'none' }}>
          <FxSprite size={340} url={A.fxConfettiBurst.url} frames={confetti.frames} fps={confetti.fps} />
        </Box>
      ) : null}
      {r.colour ? (
        <Box x={5} y={62} w={380} h={100} className="bash-banner" testId="bash-results-banner">
          <img src={bannerOf(r.colour)} alt="" />
          <span className="bash-banner__text" style={{ top: 63 - 0.82 * 40 }}>
            <DisplayText size={40} outline={4.8} drop={3.2}>
              {r.headline}
            </DisplayText>
          </span>
        </Box>
      ) : (
        <Box x={W / 2 - 120 - BANNER_PAD.x} y={78 - BANNER_PAD.top} testId="bash-results-banner">
          <Banner label={r.headline} width={240} size={40} tone="grape" />
        </Box>
      )}
      <UiText x={W / 2} y={182} size={15} weight={900} color="cream-50" anchor="middle" testId="bash-results-subtitle">
        {r.subtitle}
      </UiText>
      {winner && r.colour ? (
        <Box x={W / 2 - DISC / 2} y={DISC_Y} w={DISC} h={DISC} className="bash-winner" testId="bash-winner-car">
          <CarAnimSprite colour={r.colour} size={300} anim="victory" />
        </Box>
      ) : null}

      <Panel style={{ position: 'absolute', left: 24, top: TABLE_TOP, width: W - 48, height: Math.max(2, r.rows.length) * ROW_PITCH + 46 }}>
        <UiText x={42 - 27} y={440 - 413} size={13} weight={900} color="grape-500" ls={1.5}>
          RANK
        </UiText>
        <UiText x={120 - 27} y={440 - 413} size={13} weight={900} color="grape-500" ls={1.5} testId="bash-match-time">
          {`MATCH ${r.matchTime}`}
        </UiText>
        <UiText x={254 - 27} y={440 - 413} size={13} weight={900} color="grape-500" ls={1.5} anchor="middle">
          KOs
        </UiText>
        <UiText x={320 - 27} y={440 - 413} size={13} weight={900} color="grape-500" ls={1.5} anchor="middle">
          LIVES
        </UiText>
        {r.rows.map((row, i) => (
          <div key={row.playerId} className={`bash-table__row${i === 0 && r.colour ? ' bash-table__row--first' : ''}`} style={{ top: ROW_TOP - 413 + i * ROW_PITCH }} data-testid="bash-rank-row">
            <span className="bash-rank">
              <DisplayText size={17} fill={i === 0 && r.colour ? 'ink' : 'grape-500'} outline={0} drop={0}>
                {String(row.rank)}
              </DisplayText>
            </span>
            <span className="bash-table__cell" style={{ left: 42 }}>
              <CarChip colour={row.colour} size={34} out={row.lives === 0} />
            </span>
            <span className="bash-table__cell" style={{ left: 84, maxWidth: 120 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.you ? `${row.name} · YOU` : row.name}</span>
            </span>
            <span className="bash-table__cell" style={{ left: 254 - 35 - 10, width: 20, justifyContent: 'center' }} data-testid="bash-rank-kos">
              <DisplayText size={20} fill="grape-500" outline={0} drop={0}>
                {String(row.kos)}
              </DisplayText>
            </span>
            <span className="bash-table__cell" style={{ left: 320 - 35 - 20 }}>
              <Hearts colour={row.colour} lives={row.lives} max={row.maxLives} size={18} />
            </span>
          </div>
        ))}
      </Panel>

      <Box x={28} y={652} w={W - 56}>
        <Button icon="replay" onClick={onPlayAgain} disabled={!online || voted} testId="btn-rematch">
          PLAY AGAIN
        </Button>
      </Box>
      <Box x={28} y={734} w={W - 56}>
        <Button kind="secondary" icon="home" height={56} fontSize={22} onClick={onArcade} disabled={!online} testId="btn-arcade">
          BACK TO ARCADE
        </Button>
      </Box>
      {votesText ? (
        <UiText x={W / 2} y={820} size={15} weight={900} color="lilac-300" anchor="middle" testId="rematch-votes">
          {votesText}
        </UiText>
      ) : null}
    </Stage>
  );
}
