import { LIVES } from '@mobop/bash-sim';
import { ASSETS } from '../../assets/manifest.js';
import type { GameLobbyProps } from '../../games/types.js';
import { joinLinkFor } from '../../net/index.js';
import { driverRows, type DriverRow } from '../bash-hud-logic.js';
import { CarChip, ColourPill, Hearts } from '../components/BashArt.js';
import { Button, IconButton } from '../components/Button.js';
import { CodeTiles, QrCard } from '../components/Code.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { EmptySeat, ReadyBadge } from '../components/Players.js';
import { Stage } from '../components/Stage.js';
import { Panel } from '../components/Surfaces.js';
import { Icon } from '../components/Text.js';
import { MAX_SEATS, lobbyHint, startBlock } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const PANEL_TOP = 128;
const PANEL_H = 196;
const LIST_TOP = 367;
const ROW_PITCH = 80;

/** Lobby row: car-colour stripe, driver chip, name + YOU + host crown, colour pill + hearts, ready state. */
function DriverRowView({ row, lives, onReadyClick, disabled }: { row: DriverRow; lives: number; onReadyClick?: () => void; disabled: boolean }) {
  const state = !row.connected ? 'Away' : row.ready ? 'Ready' : 'Waiting';
  return (
    <div className={`player-row${row.you ? ' player-row--you' : ''}`} data-testid="player-row" data-colour={row.colour}>
      <span className={`player-row__stripe car-stripe--${row.colour}`} />
      <span className="bash-row__chip">
        <CarChip colour={row.colour} size={48} />
      </span>
      <span className="player-row__name">
        <span className="player-row__name-text">{row.name}</span>
        {row.you ? <span className="player-row__you">YOU</span> : null}
        {row.host ? <Icon name="crown" size={18} color="sunny-500" className="player-row__crown" /> : null}
      </span>
      <span className="bash-row__pill" data-testid="car-colour">
        <ColourPill colour={row.colour} />
        <Hearts colour={row.colour} lives={lives} max={lives} size={18} />
      </span>
      <span className={`player-row__state${row.ready ? '' : ' player-row__state--dim'}`}>{state}</span>
      {onReadyClick ? (
        <button type="button" className="player-row__badge player-row__badge--button" onClick={onReadyClick} disabled={disabled} aria-label={row.ready ? 'Not ready' : 'Ready'}>
          <ReadyBadge ready={row.ready} />
        </button>
      ) : (
        <span className="player-row__badge">
          <ReadyBadge ready={row.ready} />
        </span>
      )}
    </div>
  );
}

/**
 * Bumper Bash lobby (approved bumper-bash-lobby mock): BUMPER BASH, room code + QR, DRIVERS with each seat's car
 * colour (carColourForSlot) and lives, ready states, START GAME for the host. Back = Back to Arcade.
 */
export function BashLobbyScreen({ room, meId, online, onLeave, onShare, onReady, onStart }: GameLobbyProps) {
  const x = 20;
  const w = W - 40;
  const rows = driverRows(room.players, room.hostId, meId);
  const me = room.players.find((p) => p.id === meId) ?? null;
  const isHost = meId === room.hostId;
  const canStart = startBlock(room) === null;
  const seats = Array.from({ length: MAX_SEATS }, (_, i) => rows[i] ?? null);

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
        <IconButton icon="back" size={52} ariaLabel="Back to arcade" onClick={onLeave} testId="btn-leave" />
      </Box>
      <Title x={W / 2} y={96} size={32}>
        BUMPER BASH
      </Title>
      <Box x={W - 48 - 26} y={82 - 26}>
        <IconButton icon="share" size={52} ariaLabel="Share room link" onClick={onShare} testId="btn-share" />
      </Box>

      <Panel style={{ position: 'absolute', left: x, top: PANEL_TOP, width: w, height: PANEL_H }}>
        <UiText x={22 - 3} y={162 - PANEL_TOP - 3} size={14} weight={900} color="grape-500" ls={1.5}>
          ROOM CODE
        </UiText>
        <Box x={20 - 3} y={182 - PANEL_TOP - 3}>
          <CodeTiles code={room.code} width={42} height={58} gap={6} />
        </Box>
        <span className="bash-hint" style={{ left: 22 - 3, top: 254 - PANEL_TOP - 3 }}>
          Scan the code, or type it in Join Room.
        </span>
        <Box x={w - 140 - 3} y={146 - PANEL_TOP - 3}>
          <QrCard text={joinLinkFor(room.code)} size={126} />
        </Box>
      </Panel>

      <UiText x={x + 4} y={LIST_TOP - 12} size={14} weight={900} color="cream-50" ls={1.5}>
        DRIVERS
      </UiText>
      <UiText x={x + w - 4} y={LIST_TOP - 12} size={15} weight={900} color="lilac-300" anchor="end" testId="lobby-count">
        {`${room.players.length} / ${MAX_SEATS} · ${LIVES} lives each`}
      </UiText>
      {seats.map((r, i) => (
        <Box key={r?.id ?? `empty-${i}`} x={x} y={LIST_TOP + i * ROW_PITCH} w={w}>
          {r ? <DriverRowView row={r} lives={LIVES} disabled={!online} {...(r.you ? { onReadyClick: () => onReady(!r.ready) } : {})} /> : <EmptySeat />}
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
