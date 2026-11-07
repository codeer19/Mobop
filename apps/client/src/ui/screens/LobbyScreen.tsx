import type { RoomState } from '@mobop/protocol';
import { ASSETS } from '../../assets/manifest.js';
import { Button, IconButton } from '../components/Button.js';
import { CodeTiles, QrCard } from '../components/Code.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { EmptySeat, PlayerRow } from '../components/Players.js';
import { Panel } from '../components/Surfaces.js';
import { Stage } from '../components/Stage.js';
import { joinLinkFor } from '../../net/index.js';
import { MAX_SEATS, lobbyHint, otherTeam, playersInSlotOrder, readyCount, startBlock } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;

export interface LobbyScreenProps {
  room: RoomState;
  meId: string | null;
  /** False while the connection is not usable: every control is disabled. */
  online: boolean;
  onLeave: () => void;
  onShare: () => void;
  onReady: (ready: boolean) => void;
  onTeam: (team: 0 | 1) => void;
  onStart: () => void;
}

/** Approved screen 03: room code + QR, player list with empty seats, START GAME (host). */
export function LobbyScreen({ room, meId, online, onLeave, onShare, onReady, onTeam, onStart }: LobbyScreenProps) {
  const x = 20;
  const w = W - 40;
  const players = playersInSlotOrder(room);
  const me = room.players.find((p) => p.id === meId) ?? null;
  const isHost = meId === room.hostId;
  const canStart = startBlock(room) === null;
  const seats = Array.from({ length: MAX_SEATS }, (_, i) => players[i] ?? null);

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
        <IconButton icon="back" size={52} ariaLabel="Leave room" onClick={onLeave} />
      </Box>
      <Title x={W / 2} y={96} size={34}>
        ROOM
      </Title>
      <Box x={W - 48 - 26} y={82 - 26}>
        <IconButton icon="share" size={52} ariaLabel="Share room link" onClick={onShare} />
      </Box>

      <Panel style={{ position: 'absolute', left: x, top: 128, width: w, height: 196 }}>
        <UiText x={22 - 3} y={162 - 128 - 3} size={14} weight={900} color="grape-500" ls={1.5}>
          ROOM CODE
        </UiText>
        <Box x={20 - 3} y={180 - 128 - 3}>
          <CodeTiles code={room.code} width={40} height={54} gap={6} />
        </Box>
        <UiText x={22 - 3} y={270 - 128 - 3} size={15} opacity={0.75}>
          Scan the code, or type
        </UiText>
        <UiText x={22 - 3} y={290 - 128 - 3} size={15} opacity={0.75}>
          it in Join Room.
        </UiText>
        <Box x={w - 140 - 3} y={146 - 128 - 3}>
          <QrCard text={joinLinkFor(room.code)} size={126} />
        </Box>
      </Panel>

      <UiText x={x + 4} y={356} size={14} weight={900} color="cream-50" ls={1.5}>
        PLAYERS
      </UiText>
      <UiText x={x + w - 4} y={356} size={15} weight={900} color="lilac-300" anchor="end" testId="lobby-count">
        {`${room.players.length} / ${MAX_SEATS} · ${readyCount(room)} ready`}
      </UiText>
      {seats.map((p, i) => (
        <Box key={p?.id ?? `empty-${i}`} x={x} y={368 + i * 80} w={w}>
          {p ? (
            <PlayerRow
              name={p.name}
              avatar={p.avatar}
              team={p.team}
              ready={p.ready}
              host={p.id === room.hostId}
              you={p.id === meId}
              connected={p.connected}
              disabled={!online}
              {...(p.id === meId ? { onTeamClick: () => onTeam(otherTeam(p.team)), onReadyClick: () => onReady(!p.ready) } : {})}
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
