import { useMemo } from 'react';
import type { Team } from '@mobop/sim';
import { ASSETS } from '../../assets/manifest.js';
import { Button } from '../components/Button.js';
import { ScorePill } from '../components/Hud.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Banner, BANNER_PAD, Panel, paint } from '../components/Surfaces.js';
import { Stage } from '../components/Stage.js';
import { Icon } from '../components/Text.js';
import { outcomeFor, teamName } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const H = SCREEN.height;

export interface ResultsScreenProps {
  winner: Team | null;
  score: [number, number];
  myTeam: Team;
  /** "x of N want a rematch" */
  votes: number;
  voters: number;
  voted: boolean;
  online: boolean;
  onRematch: () => void;
  onLobby: () => void;
}

function raysPath(cx: number, cy: number, r: number, n: number): string {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = a0 + Math.PI / n;
    d += `M${cx} ${cy}L${(cx + Math.cos(a0) * r).toFixed(1)} ${(cy + Math.sin(a0) * r).toFixed(1)}L${(cx + Math.cos(a1) * r).toFixed(1)} ${(cy + Math.sin(a1) * r).toFixed(1)}Z`;
  }
  return d;
}

/** Approved confetti() from gameart.mjs: seeded, reward palette + winning team colour, ink outline. */
function Confetti({ team }: { team: Team }) {
  const pieces = useMemo(() => {
    let r = 11;
    const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const t = team === 0 ? 'coral' : 'cyan';
    const cols = ['var(--sunny-500)', 'var(--sunny-300)', 'var(--cream-50)', `var(--${t}-500)`, `var(--${t}-300)`, 'var(--lime-300)'];
    return Array.from({ length: 46 }, (_, i) => {
      const x = rnd() * W;
      const y = rnd() * 560;
      const c = cols[i % cols.length]!;
      const rot = rnd() * 180;
      const st = paint(c, 'var(--ink)', { strokeWidth: 3 });
      return i % 3 === 0 ? (
        <circle key={i} cx={x} cy={y} r={6 + rnd() * 4} style={st} />
      ) : (
        <rect key={i} x={x - 9} y={y - 5} width={18} height={10} rx={4} transform={`rotate(${rot.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})`} style={st} />
      );
    });
  }, [team]);
  return <>{pieces}</>;
}

function Backdrop({ win, winner }: { win: boolean; winner: Team }) {
  return (
    <svg className="results-backdrop" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {win ? (
        <>
          <rect width={W} height={H} style={paint('var(--grape-500)')} />
          <path d={raysPath(W / 2, 330, 1000, 20)} style={paint('var(--sunny-300)', undefined, { opacity: 0.22 })} />
          <circle cx={W / 2} cy={330} r={170} style={paint('var(--sunny-300)', undefined, { opacity: 0.25 })} />
          <Confetti team={winner} />
        </>
      ) : (
        <>
          <rect width={W} height={H} style={paint('var(--grape-700)')} />
          <path d={raysPath(W / 2, 360, 1000, 20)} style={paint('var(--grape-500)', undefined, { opacity: 0.25 })} />
          {Array.from({ length: 18 }, (_, i) => (
            <rect key={i} x={30 + ((i * 71) % 340)} y={120 + ((i * 113) % 340)} width={4} height={22} rx={2} style={paint('var(--grape-300)', undefined, { opacity: 0.35 })} />
          ))}
        </>
      )}
    </svg>
  );
}

/** Approved screens 07 (win) and 08 (lose). */
export function ResultsScreen({ winner, score, myTeam, votes, voters, voted, online, onRematch, onLobby }: ResultsScreenProps) {
  const win = outcomeFor(winner, score, myTeam) === 'win';
  const w: Team = winner ?? (score[0] >= score[1] ? 0 : 1);
  const sub = win ? `Team ${teamName(w)} wins the match` : `Team ${teamName(w)} wins · you were on ${teamName(myTeam)}`;
  const crownX = w === 0 ? 104 : W - 104;
  const sparkle = ASSETS.sprites.sparkle.url;
  return (
    <Stage backdrop={win ? 'var(--grape-500)' : 'var(--grape-700)'} underlay={<Backdrop win={win} winner={w} />} testId={win ? 'screen-results-win' : 'screen-results-lose'}>
      {win ? (
        <>
          <Box x={42} y={162} w={306}>
            <img className="art" src={ASSETS.characters.bloopVictory.url} alt="Bloop celebrates" />
          </Box>
          <Box x={80 - 20} y={250 - 20} w={40}>
            <img className="art" src={sparkle} alt="" />
          </Box>
          <Box x={318 - 14} y={216 - 14} w={28}>
            <img className="art" src={sparkle} alt="" />
          </Box>
          <Box x={326 - 18} y={380 - 18} w={36}>
            <img className="art" src={sparkle} alt="" />
          </Box>
        </>
      ) : (
        <Box x={16} y={140} w={358}>
          <img className="art" src={ASSETS.characters.bloopDefeat.url} alt="Bloop is sad" />
        </Box>
      )}
      <Box x={W / 2 - 140 - BANNER_PAD.x} y={92 - BANNER_PAD.top}>
        <Banner label={win ? 'VICTORY!' : 'SO CLOSE!'} width={280} size={44} tone={win ? 'sunny' : 'grape'} />
      </Box>
      <UiText x={W / 2} y={190} size={16} weight={900} color="cream-50" anchor="middle">
        {sub}
      </UiText>

      <Panel style={{ position: 'absolute', left: 28, top: 482, width: W - 56, height: 128 }}>
        <Box x={56 - 31} y={512 - 485}>
          <ScorePill team={0} score={score[0]} width={96} height={60} label={false} />
        </Box>
        <Box x={W - 152 - 31} y={512 - 485}>
          <ScorePill team={1} score={score[1]} width={96} height={60} label={false} />
        </Box>
        <Title x={W / 2 - 31} y={560 - 485} size={40} fill="grape-500" outline={0} drop={0}>
          –
        </Title>
        <UiText x={104 - 31} y={596 - 485} size={13} weight={900} anchor="middle" ls={1.2}>
          TEAM CORAL
        </UiText>
        <UiText x={W - 104 - 31} y={596 - 485} size={13} weight={900} anchor="middle" ls={1.2}>
          TEAM CYAN
        </UiText>
        <Box x={crownX - 15 - 31} y={500 - 15 - 485}>
          <Icon name="crown" size={30} color="sunny-500" />
        </Box>
      </Panel>

      <Box x={28} y={640} w={W - 56}>
        <Button icon="replay" onClick={onRematch} disabled={!online || voted} testId="btn-rematch">
          REMATCH
        </Button>
      </Box>
      <Box x={28} y={726} w={W - 56}>
        <Button kind="secondary" icon="home" height={56} fontSize={22} onClick={onLobby} disabled={!online} testId="btn-lobby">
          BACK TO LOBBY
        </Button>
      </Box>
      {voters > 1 ? (
        <UiText x={W / 2} y={816} size={15} weight={900} color="lilac-300" anchor="middle" testId="rematch-votes">
          {`${votes} of ${voters} want a rematch`}
        </UiText>
      ) : null}
    </Stage>
  );
}
