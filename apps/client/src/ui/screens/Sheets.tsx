import { useEffect, useRef, useState } from 'react';
import { ASSETS } from '../../assets/manifest.js';
import { Button, IconButton } from '../components/Button.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Sheet } from '../components/Sheet.js';
import { useStageLayout } from '../components/Stage.js';
import { CARD_SHORT_MM, PX_PER_MM_RANGE } from '../device-metrics.js';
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
  /** Effective CSS px per mm (manual calibration, else detected, else default). */
  pxPerMm: number;
  /** Value read from the native DeviceMetrics plugin (null on the web). */
  detectedPxPerMm: number | null;
  /** True when the user moved the calibration slider (it then overrides the detected value). */
  manualPxPerMm: boolean;
  /** The saved game server, or null when none is known. */
  serverUrl: string | null;
  /** Opened from PLAY without a server: focus the server field. */
  serverPrompt?: boolean;
  onName: (name: string) => void;
  onPxPerMm: (v: number) => void;
  /** Clears the manual calibration (shown only when a detected value exists and the slider was moved). */
  onUseDetected?: () => void;
  /** Checks and saves a typed server address (empty = forget it). Resolves whether it worked. */
  onServer: (raw: string) => Promise<boolean>;
  onDismiss: () => void;
}

type ServerStatus = 'idle' | 'checking' | 'ok' | 'bad';

/** Settings: player name, game server address and the screen-size calibration (credit-card width). */
export function SettingsSheet({ name, pxPerMm, detectedPxPerMm, manualPxPerMm, serverUrl, serverPrompt, onName, onPxPerMm, onUseDetected, onServer, onDismiss }: SettingsSheetProps) {
  const [draft, setDraft] = useState(name);
  const [server, setServer] = useState(serverUrl ?? '');
  const [status, setStatus] = useState<ServerStatus>('idle');
  const serverInput = useRef<HTMLInputElement>(null);
  const { scale } = useStageLayout();
  useEffect(() => {
    if (serverPrompt) serverInput.current?.focus({ preventScroll: true });
  }, [serverPrompt]);
  // The bar must be the card's short side (53.98 mm) on the real screen, so undo the stage scale.
  // The long side (85.6 mm) is wider than most phones and ran off the screen.
  const barWidth = (CARD_SHORT_MM * pxPerMm) / scale;
  const top = 176;
  const changed = server.trim() !== (serverUrl ?? '');

  const test = async (): Promise<boolean> => {
    setStatus('checking');
    const ok = await onServer(server);
    setStatus(ok ? 'ok' : 'bad');
    return ok;
  };

  const useDetected = detectedPxPerMm !== null && manualPxPerMm && onUseDetected !== undefined;
  const detectedLabel = detectedPxPerMm === null || useDetected ? null : manualPxPerMm ? `Manual · detected ${detectedPxPerMm.toFixed(2)}` : `Detected ${detectedPxPerMm.toFixed(2)} px/mm`;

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
        GAME SERVER
      </UiText>
      <UiText x={28} y={238} size={15} opacity={serverPrompt ? 1 : 0.75} weight={serverPrompt ? 900 : 800} testId="server-help">
        Enter the address shown by the MOBOP
      </UiText>
      <UiText x={28} y={258} size={15} opacity={serverPrompt ? 1 : 0.75} weight={serverPrompt ? 900 : 800}>
        server on your laptop.
      </UiText>
      <Box x={28} y={272} w={W - 56 - 72}>
        <input
          ref={serverInput}
          className={`name-input server-input${status === 'ok' ? ' name-input--ok' : ''}${status === 'bad' ? ' name-input--bad' : ''}`}
          data-testid="server-input"
          aria-label="Game server address"
          placeholder="http://192.168.1.20:3001"
          value={server}
          inputMode="url"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setServer(e.target.value);
            setStatus('idle');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && status !== 'checking') void test();
          }}
        />
      </Box>
      <Box x={W - 28 - 56} y={276}>
        <IconButton icon="check" kind="brand" ariaLabel="Check game server" onClick={() => void test()} disabled={status === 'checking'} testId="btn-server-check" />
      </Box>

      <UiText x={28} y={374} size={15} weight={900} color="grape-500" ls={1.5}>
        SCREEN SIZE
      </UiText>
      {detectedLabel ? (
        <UiText x={W - 28} y={374} size={15} weight={900} color="lime-900" anchor="end" testId="px-detected">
          {detectedLabel}
        </UiText>
      ) : null}
      {useDetected ? (
        <button type="button" className="text-btn" style={{ right: 28 - 12, top: 342 }} onClick={onUseDetected} data-testid="btn-use-detected">
          {`Use detected (${detectedPxPerMm.toFixed(2)})`}
        </button>
      ) : null}
      <UiText x={28} y={398} size={15} opacity={0.75}>
        Hold a bank card upright on the screen and
      </UiText>
      <UiText x={28} y={418} size={15} opacity={0.75}>
        drag until the bar matches its short side.
      </UiText>
      <Box x={W / 2 - barWidth / 2} y={436} w={barWidth} h={44} className="calib-bar" testId="calib-bar" />
      <Box x={28} y={492} w={W - 56}>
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
      <Box x={28} y={556} w={W - 56}>
        <Button
          icon="check"
          disabled={status === 'checking'}
          testId="btn-settings-done"
          onClick={() => {
            void (async () => {
              if (draft.trim()) onName(draft.trim());
              // An edited server address must answer before the sheet closes.
              if (changed && status !== 'ok' && !(await test())) return;
              onDismiss();
            })();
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
  const lines = ['Swipe to push your slime. Swipe up to jump.', 'Swipe into the ball to hit it that way.', 'In the air, swipe to steer or dive. Keep', 'the ball off your floor, land it on theirs!'];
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
