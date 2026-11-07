import { useState } from 'react';
import { ASSETS } from '../../assets/manifest.js';
import { Button } from '../components/Button.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Sheet } from '../components/Sheet.js';
import { useStageLayout } from '../components/Stage.js';
import { CARD_WIDTH_MM, PX_PER_MM_RANGE } from '../device-metrics.js';
import { SCREEN } from '../tokens.js';
import { NAME_MAX } from '../use-room.js';

const W = SCREEN.width;

function NameField({ value, onChange, onEnter, autoFocus }: { value: string; onChange: (v: string) => void; onEnter?: () => void; autoFocus?: boolean }) {
  return (
    <input
      className="name-input"
      data-testid="name-input"
      aria-label="Your name"
      placeholder="Your name"
      value={value}
      maxLength={NAME_MAX}
      autoFocus={autoFocus}
      autoComplete="nickname"
      onChange={(e) => onChange(e.target.value.slice(0, NAME_MAX))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onEnter?.();
      }}
    />
  );
}

/** Asked once before the first create / join; stored in localStorage `mobop.name`. */
export function NameSheet({ initial, onDone, onDismiss }: { initial: string; onDone: (name: string) => void; onDismiss: () => void }) {
  const [name, setName] = useState(initial);
  const ok = name.trim().length > 0;
  const top = 470;
  return (
    <Sheet top={top} onDismiss={onDismiss} testId="sheet-name">
      <Title x={28} y={64} size={30} anchor="start" fill="grape-500" outline={0} drop={0}>
        What's your name?
      </Title>
      <UiText x={28} y={92} size={15} opacity={0.75}>
        Friends see it in the room.
      </UiText>
      <Box x={28} y={112} w={W - 56}>
        <NameField value={name} onChange={setName} onEnter={() => ok && onDone(name.trim())} autoFocus />
      </Box>
      <Box x={28} y={200} w={W - 56}>
        <Button icon="check" onClick={() => onDone(name.trim())} disabled={!ok} testId="btn-name-ok">
          LET'S GO
        </Button>
      </Box>
    </Sheet>
  );
}

export interface SettingsSheetProps {
  name: string;
  pxPerMm: number;
  onName: (name: string) => void;
  onPxPerMm: (v: number) => void;
  onDismiss: () => void;
}

/** Settings: player name and the one-time screen-size calibration (credit-card width). */
export function SettingsSheet({ name, pxPerMm, onName, onPxPerMm, onDismiss }: SettingsSheetProps) {
  const [draft, setDraft] = useState(name);
  const { scale } = useStageLayout();
  // The bar must be CARD_WIDTH_MM on the real screen, so undo the stage scale.
  const barWidth = (CARD_WIDTH_MM * pxPerMm) / scale;
  const top = 300;
  return (
    <Sheet top={top} onDismiss={onDismiss} testId="sheet-settings">
      <Title x={28} y={64} size={30} anchor="start" fill="grape-500" outline={0} drop={0}>
        Settings
      </Title>
      <UiText x={28} y={100} size={15} weight={900} color="grape-500" ls={1.5}>
        YOUR NAME
      </UiText>
      <Box x={28} y={112} w={W - 56}>
        <NameField value={draft} onChange={setDraft} />
      </Box>
      <UiText x={28} y={214} size={15} weight={900} color="grape-500" ls={1.5}>
        SCREEN SIZE
      </UiText>
      <UiText x={28} y={238} size={15} opacity={0.75}>
        Hold a bank card on the screen and drag
      </UiText>
      <UiText x={28} y={258} size={15} opacity={0.75}>
        until the bar is exactly as wide as the card.
      </UiText>
      <Box x={W / 2 - barWidth / 2} y={276} w={barWidth} h={44} className="calib-bar" testId="calib-bar" />
      <Box x={28} y={340} w={W - 56}>
        <input
          className="calib-slider"
          type="range"
          aria-label="Screen size"
          min={PX_PER_MM_RANGE.min}
          max={PX_PER_MM_RANGE.max}
          step={0.01}
          value={pxPerMm}
          onChange={(e) => onPxPerMm(Number(e.target.value))}
        />
      </Box>
      <Box x={28} y={392} w={W - 56}>
        <Button
          icon="check"
          onClick={() => {
            if (draft.trim()) onName(draft.trim());
            onDismiss();
          }}
        >
          DONE
        </Button>
      </Box>
    </Sheet>
  );
}

/** One-screen tutorial (product pillar: understood in five seconds). */
export function HowToSheet({ onDismiss }: { onDismiss: () => void }) {
  const top = 330;
  const lines = ['Flick Bloop when it is on your phone.', 'Tap Bloop for a soft bump to a teammate.', 'Max 3 touches per side. Keep Bloop', 'off your floor, land it on theirs!'];
  return (
    <Sheet top={top} onDismiss={onDismiss} testId="sheet-howto">
      <Title x={28} y={64} size={30} anchor="start" fill="grape-500" outline={0} drop={0}>
        How to play
      </Title>
      <Box x={W / 2 - 60} y={84} w={120}>
        <img className="art" src={ASSETS.sprites.flickHint.url} alt="" />
      </Box>
      {lines.map((l, i) => (
        <UiText key={l} x={W / 2} y={236 + i * 24} size={16} weight={900} anchor="middle">
          {l}
        </UiText>
      ))}
      <Box x={28} y={340} w={W - 56}>
        <Button icon="check" onClick={onDismiss}>
          GOT IT
        </Button>
      </Box>
    </Sheet>
  );
}
