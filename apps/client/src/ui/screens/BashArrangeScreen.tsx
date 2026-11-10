import { ASSETS } from '../../assets/manifest.js';
import { colourName } from '../../game/bash-view.js';
import type { GameArrangeProps } from '../../games/types.js';
import { driverRows } from '../bash-hud-logic.js';
import { CarChip } from '../components/BashArt.js';
import { Button } from '../components/Button.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Stage } from '../components/Stage.js';
import { Panel } from '../components/Surfaces.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const PHONE_W = 84;
const PHONE_H = 176;
const PHONE_GAP = 2;
const ROW_TOP = 244;
/** The mini arena inside the row of phones (one rounded rect across every phone). */
const ARENA = { left: 10, right: 10, top: 28, bottom: 12 } as const;
/** Where each phone's car sits in the mini arena (y inside the phone), so the row reads as one floor. */
const CAR_Y = [96, 72, 116, 82] as const;

/**
 * Bumper Bash arrange (approved bumper-bash-arrange mock): "Line up your phones", this phone's driver, the phones
 * 1..N in a row forming one arena (the edge only on the outside), "You are phone n · COLOUR", I'M IN PLACE.
 */
export function BashArrangeScreen({ room, meId, online, onPlaced }: GameArrangeProps) {
  const rows = driverRows(room.players, room.hostId, meId);
  const n = Math.max(1, rows.length);
  const mineIdx = Math.max(0, rows.findIndex((r) => r.you));
  const mine = rows[mineIdx];
  const rowW = n * PHONE_W + (n - 1) * PHONE_GAP;
  const rowX = W / 2 - rowW / 2;
  const me = room.players.find((p) => p.id === meId);
  const placed = me?.placed ?? false;
  const unplaced = room.players.filter((p) => !p.placed && p.id !== meId);
  return (
    <Stage background={ASSETS.ui.lobbyBackground.url} backdrop="var(--grape-500)" testId="screen-arrange">
      <Title x={W / 2} y={104} size={28}>
        Line up your phones
      </Title>
      <UiText x={W / 2} y={134} size={15} weight={900} color="lilac-300" anchor="middle">
        One arena across every screen.
      </UiText>
      {mine ? (
        <Box x={W / 2 - 32} y={160} w={64} h={64} className="bash-arrange__ring">
          <CarChip colour={mine.colour} size={58} />
        </Box>
      ) : null}
      <span className="bash-arrange__marker" style={{ left: rowX + mineIdx * (PHONE_W + PHONE_GAP) + PHONE_W / 2 - 9, top: ROW_TOP - 18 }} />
      {rows.map((r, i) => {
        const px = i * (PHONE_W + PHONE_GAP);
        return (
          <Box key={r.id} x={rowX + px} y={ROW_TOP} w={PHONE_W} h={PHONE_H} className={`bash-phone${r.you ? ' bash-phone--you' : ''}`} testId={r.you ? 'arrange-phone-you' : 'arrange-phone'}>
            <span
              className="bash-phone__arena"
              style={{ left: ARENA.left - px - 3, top: ARENA.top - 3, width: rowW - ARENA.left - ARENA.right - 8, height: PHONE_H - ARENA.top - ARENA.bottom - 8 }}
            />
            <span className="bash-phone__car" style={{ left: PHONE_W / 2 - 12 - 3, top: (CAR_Y[i] ?? 90) - 12 - 3 }}>
              <CarChip colour={r.colour} size={24} />
            </span>
          </Box>
        );
      })}
      {rows.map((r, i) => (
        <span key={r.id} style={{ position: 'absolute', left: rowX + i * (PHONE_W + PHONE_GAP), width: PHONE_W, top: ROW_TOP + PHONE_H + 14, display: 'flex', justifyContent: 'center', lineHeight: 1 }}>
          <DisplayText size={26} fill={r.you ? 'sunny-300' : 'lilac-100'} outline={3} drop={2}>
            {String(i + 1)}
          </DisplayText>
        </span>
      ))}
      <UiText x={W / 2} y={490} size={17} weight={900} color="cream-50" anchor="middle" testId="arrange-position">
        {mine ? `You are phone ${mineIdx + 1} · ${colourName(mine.colour)}` : 'Line up the phones'}
      </UiText>
      <span style={{ display: 'none' }} data-testid="arrange-of">{`${mineIdx + 1} of ${n}`}</span>

      <Panel style={{ position: 'absolute', left: 36, top: 512, width: W - 72, height: 146 }}>
        <UiText x={(W - 72) / 2 - 3} y={545 - 515} size={13} weight={900} color="grape-500" anchor="middle" ls={1.5}>
          THE EDGE IS ONLY ON THE OUTSIDE
        </UiText>
        <UiText x={(W - 72) / 2 - 3} y={574 - 515} size={15} weight={900} anchor="middle">
          Cars drive across the gaps between
        </UiText>
        <UiText x={(W - 72) / 2 - 3} y={597 - 515} size={15} weight={900} anchor="middle">
          phones. Keep the screens touching,
        </UiText>
        <UiText x={(W - 72) / 2 - 3} y={620 - 515} size={15} weight={900} anchor="middle">
          in this order, short edges facing you.
        </UiText>
        <span className="bash-arrange__strip" style={{ left: (W - 72) / 2 - 46 - 3, top: 632 - 515, width: 92 }} />
      </Panel>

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
