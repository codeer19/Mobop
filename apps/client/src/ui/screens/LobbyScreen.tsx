import type { RoomState } from '@mobop/protocol';
import { ASSETS } from '../../assets/manifest.js';
import { Button, IconButton } from '../components/Button.js';
import { CodeTiles, QrCard } from '../components/Code.js';
import { CourtRow, TrackRow } from '../components/CourtRow.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { EmptySeat, PlayerRow } from '../components/Players.js';
import { Panel } from '../components/Surfaces.js';
import { Stage } from '../components/Stage.js';
import { joinLinkFor } from '../../net/index.js';
import { phoneOrder } from '../chase-hud-logic.js';
import { MAX_SEATS, courtDiagram, lobbyHint, matchFormat, playersInSlotOrder, readyCount, startBlock } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
/** v2: the room panel grows by 24 px for the court row; the list below moves down and packs rows 2 px tighter. */
const PANEL_H = 220;
const LIST_TOP = 384;
const ROW_PITCH = 78;

export interface LobbyScreenProps {
  room: RoomState;
  meId: string | null;
  /** False while the connection is not usable: every control is disabled. */
  online: boolean;
  onLeave: () => void;
  onShare: () => void;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  /**
   * 'teams' (Slime Volley, default): automatic teams as a court row with the net, team chips.
   * 'track' (Ghost Chase): phones 1..N in join order along one looping track, no team colours.
   */
  layout?: 'teams' | 'track';
}

/**
 * Lobby (approved screen 03, v2 change): room code + QR, the automatic teams as a phone-row diagram
 * with the match format, player list with empty seats, START GAME (host). Teams are not switchable.
 */
export function LobbyScreen({ room, meId, online, onLeave, onShare, onReady, onStart, layout = 'teams' }: LobbyScreenProps) {
  const track = layout === 'track';
  const x = 20;
  const w = W - 40;
  const players = playersInSlotOrder(room);
  const me = room.players.find((p) => p.id === meId) ?? null;
  const isHost = meId === room.hostId;
  const canStart = startBlock(room) === null;
  const seats = Array.from({ length: MAX_SEATS }, (_, i) => players[i] ?? null);
  const format = matchFormat(room.players);

  let action;
  if (me && !me.ready) {
    action = (
      <Button icon="check" onClick={() => onReady(true)} disabled={!online} testId="btn-ready">
        I'M READY
      </Button>
    );
  } else if (isHost) {
    action = (
      <Button icon="play" onClick={onStart} disabled={!online || !canStart} testId="btn-start">
        START GAME
      </Button>
    );
  } else {
    action = (
      <Button kind="secondary" icon="close" onClick={() => onReady(false)} disabled={!online} testId="btn-unready">
        NOT READY
      </Button>
    );
  }

  return (
    <Stage background={ASSETS.ui.lobbyBackground.url} backdrop="var(--grape-500)" testId="screen-lobby">
      <Box x={48 - 26} y={82 - 26}>
        <IconButton icon="back" size={52} ariaLabel="Leave room" onClick={onLeave} testId="btn-leave" />
      </Box>
      <Title x={W / 2} y={96} size={34}>
        ROOM
      </Title>
      <Box x={W - 48 - 26} y={82 - 26}>
        <IconButton icon="share" size={52} ariaLabel="Share room link" onClick={onShare} />
      </Box>

      <Panel style={{ position: 'absolute', left: x, top: 128, width: w, height: PANEL_H }}>
        <UiText x={22 - 3} y={162 - 128 - 3} size={14} weight={900} color="grape-500" ls={1.5}>
          ROOM CODE
        </UiText>
        <Box x={20 - 3} y={180 - 128 - 3}>
          <CodeTiles code={room.code} width={40} height={54} gap={6} />
        </Box>
        <UiText x={22 - 3} y={262 - 128 - 3} size={14} weight={900} color="grape-500" ls={1.5} testId="lobby-format">
          {track ? `TRACK · ${players.length} ${players.length === 1 ? 'PHONE' : 'PHONES'}` : format ? `TEAMS · ${format}` : 'TEAMS'}
        </UiText>
        <Box x={22 - 3} y={272 - 128 - 3}>
          {track ? <TrackRow phones={phoneOrder(room.players, meId)} /> : <CourtRow diagram={courtDiagram(room, meId)} />}
        </Box>
        <UiText x={22 - 3} y={338 - 128 - 3} size={15} opacity={0.75}>
          Scan the code, or type it in Join Room.
        </UiText>
        <Box x={w - 140 - 3} y={146 - 128 - 3}>
          <QrCard text={joinLinkFor(room.code)} size={126} />
        </Box>
      </Panel>

      <UiText x={x + 4} y={LIST_TOP - 12} size={14} weight={900} color="cream-50" ls={1.5}>
        PLAYERS
      </UiText>
      <UiText x={x + w - 4} y={LIST_TOP - 12} size={15} weight={900} color="lilac-300" anchor="end" testId="lobby-count">
        {`${room.players.length} / ${MAX_SEATS} · ${readyCount(room)} ready`}
      </UiText>
      {seats.map((p, i) => (
        <Box key={p?.id ?? `empty-${i}`} x={x} y={LIST_TOP + i * ROW_PITCH} w={w}>
          {p ? (
            <PlayerRow
              name={p.name}
              avatar={p.avatar}
              team={track ? null : p.team}
              {...(track ? { phone: i + 1 } : {})}
              ready={p.ready}
              host={p.id === room.hostId}
              you={p.id === meId}
              connected={p.connected}
              disabled={!online}
              {...(p.id === meId ? { onReadyClick: () => onReady(!p.ready) } : {})}
            />
          ) : (
            <EmptySeat />
          )}
        </Box>
      ))}

      <Box x={x} y={704} w={w}>
        {action}
      </Box>
      <UiText x={W / 2} y={806} size={15} color="lilac-300" anchor="middle" testId="lobby-hint">
        {lobbyHint(room, meId)}
      </UiText>
    </Stage>
  );
}
