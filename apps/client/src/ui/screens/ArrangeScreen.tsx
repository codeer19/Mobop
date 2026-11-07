import type { RoomState } from '@mobop/protocol';
import type { Team } from '@mobop/sim';
import { ASSETS } from '../../assets/manifest.js';
import { Button, IconButton } from '../components/Button.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { PositionBadge } from '../components/Surfaces.js';
import { Stage } from '../components/Stage.js';
import { Icon } from '../components/Text.js';
import { playersInSlotOrder } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const teamKey = (t: Team) => (t === 0 ? 'coral' : 'cyan');

export interface ArrangeScreenProps {
  room: RoomState;
  meId: string | null;
  online: boolean;
  onPlaced: () => void;
  /** Back to Lobby for the whole room (the server accepts game:lobby while arranging). */
  onBack: () => void;
}

/** Edge stripe (14 x 560) in the neighbour's team colour, with three chevrons pointing at the edge. */
function Stripe({ side, team }: { side: 'left' | 'right'; team: Team }) {
  const x = side === 'left' ? 0 : W - 14;
  return (
    <>
      <span className={`arrange-stripe arrange-stripe--${teamKey(team)}`} style={{ left: x, top: 150 }} data-testid={`stripe-${side}`} />
      {[0, 1, 2].map((i) => (
        <Box key={i} x={side === 'left' ? 34 - 11 : W - 34 - 11} y={360 + i * 60 - 11} style={side === 'right' ? { transform: 'rotate(180deg)' } : undefined}>
          <Icon name="back" size={22} color="cream-50" />
        </Box>
      ))}
    </>
  );
}

/** Approved screen 04: "n of N" badge, team side, alignment stripes on edges with a neighbour, mini row, I'M IN PLACE. */
export function ArrangeScreen({ room, meId, online, onPlaced, onBack }: ArrangeScreenProps) {
  const players = playersInSlotOrder(room);
  const total = players.length;
  const me = players.find((p) => p.id === meId);
  const slot = me?.slot ?? 0;
  const team: Team = me?.team ?? 0;
  const left = players.find((p) => p.slot === slot - 1);
  const right = players.find((p) => p.slot === slot + 1);
  const coralCount = players.filter((p) => p.team === 0).length;
  const rowW = total * 52 - 8;
  const rowX = W / 2 - rowW / 2;
  const netX = rowX + coralCount * 52 - 4;
  const unplaced = players.filter((p) => !p.placed && p.id !== meId);
  const placed = me?.placed ?? false;

  return (
    <Stage background={ASSETS.ui.lobbyBackground.url} backdrop="var(--grape-500)" testId="screen-arrange">
      {/* Same back button and position as the lobby (52 px visual, 56 px hit area). */}
      <Box x={48 - 26} y={82 - 26}>
        <IconButton icon="back" size={52} ariaLabel="Back to lobby" onClick={onBack} disabled={!online} testId="btn-arrange-back" />
      </Box>
      {/* 28 px (scale step) instead of the approved 32 px so the title clears the back button by ~16 px. */}
      <Title x={W / 2} y={104} size={28}>
        Place your phone
      </Title>
      <UiText x={W / 2} y={134} size={15} color="lilac-300" anchor="middle">
        Line up the coloured edges with your neighbours.
      </UiText>
      {left ? <Stripe side="left" team={left.team} /> : null}
      {right ? <Stripe side="right" team={right.team} /> : null}
      <Box x={W / 2 - 82} y={370 - 82}>
        <PositionBadge n={slot + 1} total={total} team={team} />
      </Box>
      <UiText x={W / 2} y={540} size={16} weight={900} color="cream-50" anchor="middle" ls={1.5} testId="arrange-team">
        {team === 0 ? 'TEAM CORAL · LEFT SIDE' : 'TEAM CYAN · RIGHT SIDE'}
      </UiText>
      <UiText x={netX} y={584} size={13} weight={900} color="cream-50" anchor="middle">
        Net
      </UiText>
      {players.map((p) => {
        const on = p.id === meId;
        return (
          <Box key={p.id} x={rowX + p.slot * 52} y={600} w={44} h={80} className={`mini-phone${on ? ` mini-phone--on mini-phone--${teamKey(p.team)}` : ''}`}>
            <span className="mini-phone__n">{p.slot + 1}</span>
          </Box>
        );
      })}
      <span className="mini-net" style={{ left: netX - 2, top: 592 }} />
      <Box x={36} y={724} w={W - 72}>
        <Button icon="check" onClick={onPlaced} disabled={!online || placed} testId="btn-placed">
          {placed ? 'WAITING…' : "I'M IN PLACE"}
        </Button>
      </Box>
      {placed && unplaced.length > 0 ? (
        <UiText x={W / 2} y={816} size={15} color="lilac-300" anchor="middle">
          {`Waiting for ${unplaced.map((p) => p.name).join(', ')}…`}
        </UiText>
      ) : null}
    </Stage>
  );
}
