import { ASSETS } from '../../assets/manifest.js';
import { ghostChaseAssets } from '../../assets/ghost-chase/manifest.js';
import type { GameArrangeProps } from '../../games/types.js';
import { phoneOrder } from '../chase-hud-logic.js';
import { Button, IconButton } from '../components/Button.js';
import { GhostFrame } from '../components/ChaseArt.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Stage } from '../components/Stage.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
const PHONE_W = 66;
const PHONE_H = 120;
const PHONE_GAP = 12;
const ROW_TOP = 330;
const TRACK_Y = 408;

/**
 * Ghost Chase arrange (approved ghost-chase-arrange mock): "Line up your phones", the lantern, the phones
 * 1..N in join order with this phone lit and the ghost on it, the track running across them and the loop
 * back to phone 1, I'M IN PLACE.
 */
export function ChaseArrangeScreen({ room, meId, online, onPlaced, onBack }: GameArrangeProps) {
  const phones = phoneOrder(room.players, meId);
  const n = phones.length;
  const mine = phones.find((p) => p.you)?.n ?? 1;
  const rowW = n * PHONE_W + (n - 1) * PHONE_GAP;
  const rowX = W / 2 - rowW / 2;
  const left = rowX - 14;
  const right = rowX + rowW + 14;
  const me = room.players.find((p) => p.id === meId);
  const placed = me?.placed ?? false;
  const unplaced = room.players.filter((p) => !p.placed && p.id !== meId);
  const loopBottom = 492;
  const loop = `M${right} ${TRACK_Y} C${right + 22} ${TRACK_Y + 8} ${right + 22} ${loopBottom} ${right - 34} ${loopBottom} L${left + 34} ${loopBottom} C${left - 22} ${loopBottom} ${left - 22} ${TRACK_Y + 8} ${left} ${TRACK_Y}`;
  return (
    <Stage background={ASSETS.ui.lobbyBackground.url} backdrop="var(--grape-500)" testId="screen-arrange">
      <Box x={48 - 26} y={82 - 26}>
        <IconButton icon="back" size={52} ariaLabel="Back to lobby" onClick={onBack} disabled={!online} testId="btn-arrange-back" />
      </Box>
      {/* 28 px (scale step) and moved right of centre so the title clears the back button. */}
      <Title x={W / 2 + 12} y={104} size={28}>
        Line up your phones
      </Title>
      <UiText x={W / 2} y={134} size={15} weight={900} color="lilac-300" anchor="middle">
        One track runs across every screen.
      </UiText>

      <span className="chase-arrange__glow" style={{ left: W / 2 - 74, top: 222 - 74 }} />
      <Box x={W / 2 - 34} y={176} w={68}>
        <img className="art" src={ghostChaseAssets.hudActiveLanternBadge.url} alt="" />
      </Box>

      <svg className="chase-arrange__loop" viewBox={`0 0 ${W} 844`} aria-hidden>
        <path d={loop} style={{ fill: 'none', stroke: 'var(--ink)', strokeWidth: 14, strokeLinecap: 'round' }} />
        <path d={loop} style={{ fill: 'none', stroke: 'var(--sunny-300)', strokeWidth: 8, strokeLinecap: 'round' }} />
      </svg>
      {phones.map((p, i) => (
        <Box key={p.id} x={rowX + i * (PHONE_W + PHONE_GAP)} y={ROW_TOP} w={PHONE_W} h={PHONE_H} className={`chase-phone${p.you ? ' chase-phone--you' : ''}`} testId={p.you ? 'arrange-phone-you' : 'arrange-phone'}>
          <span className="chase-phone__floor" />
          <span className="chase-phone__n">
            <DisplayText size={24} fill={p.you ? 'cream-50' : 'lilac-300'} outline={3} drop={2}>
              {String(p.n)}
            </DisplayText>
          </span>
          {p.you ? <GhostFrame size={84} style={{ position: 'absolute', left: PHONE_W / 2 - 42 - 3, top: PHONE_H - 30 - 84 * (240 / 256) - 3 }} /> : null}
        </Box>
      ))}
      <span className="chase-arrange__track" style={{ left: left + 10, top: TRACK_Y - 3, width: right - left - 20 }} />
      <svg className="chase-arrange__loop" viewBox={`0 0 ${W} 844`} aria-hidden>
        <path d={`M${left - 6} ${TRACK_Y - 11} L${left + 6} ${TRACK_Y} L${left - 6} ${TRACK_Y + 11}`} style={{ fill: 'none', stroke: 'var(--ink)', strokeWidth: 11, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        <path d={`M${left - 6} ${TRACK_Y - 11} L${left + 6} ${TRACK_Y} L${left - 6} ${TRACK_Y + 11}`} style={{ fill: 'none', stroke: 'var(--sunny-300)', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      </svg>
      <UiText x={W / 2} y={526} size={13} weight={900} color="sunny-300" anchor="middle" ls={1.5}>
        {n > 1 ? 'LOOPS BACK TO 1' : 'LOOPS AROUND'}
      </UiText>

      <UiText x={W / 2} y={606} size={15} weight={900} color="cream-50" anchor="middle" testId="arrange-position">
        {`You are phone ${mine}. Keep the screens touching,`}
      </UiText>
      <UiText x={W / 2} y={628} size={15} weight={900} color="cream-50" anchor="middle">
        in this order, short edges facing you.
      </UiText>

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
