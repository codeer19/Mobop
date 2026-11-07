import { useEffect, useRef, type CSSProperties } from 'react';
import { ROOM_CODE_LENGTH } from '@mobop/protocol';
import { ASSETS } from '../../assets/manifest.js';
import { moodFrame } from '../../game/ball-pose.js';
import { Button, IconButton } from '../components/Button.js';
import { CodeTiles } from '../components/Code.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Sheet } from '../components/Sheet.js';
import { sanitizeCode } from '../deep-link.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
/**
 * Sheet top edge. 4 px above the approved 392 so the JOIN ROOM lip ends at y = 804 (button box incl.
 * shadow at 808), clear of the 34 px bottom safe area that starts at 810 (QA-6).
 */
const TOP = 388;

export interface PlaySheetProps {
  code: string;
  onCodeChange: (code: string) => void;
  onCreate: () => void;
  onJoin: () => void;
  onDismiss: () => void;
  busy: boolean;
  /** Controls are disabled while the network client cannot send. */
  autoFocus?: boolean;
}

/** Bloop face cell from the approved ball-faces sheet as a CSS sprite. */
export function FaceSprite({ mood, size, style }: { mood: Parameters<typeof moodFrame>[0]; size: number; style?: CSSProperties }) {
  const s = ASSETS.sprites.ballFaces;
  const frame = moodFrame(mood);
  return (
    <span
      className="face-sprite"
      style={{
        width: size,
        height: size,
        backgroundImage: `url("${s.url}")`,
        backgroundSize: `${s.frameCount * 100}% 100%`,
        backgroundPosition: `${(frame / (s.frameCount - 1)) * 100}% 0`,
        ...style,
      }}
    />
  );
}

/** Approved screen 02: create a room, or type a 4-letter code (QR scan opens the code entry for now). */
export function PlaySheet({ code, onCodeChange, onCreate, onJoin, onDismiss, busy, autoFocus }: PlaySheetProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const focus = () => input.current?.focus();
  const complete = code.length === ROOM_CODE_LENGTH;
  const top = TOP;
  return (
    <Sheet
      top={top}
      onDismiss={onDismiss}
      testId="sheet-play"
      peek={<FaceSprite mood="mischievous" size={164} style={{ position: 'absolute', left: W - 90 - 82, top: top - 132 }} />}
    >
      <Title x={28} y={64} size={30} anchor="start" fill="grape-500" outline={0} drop={0}>
        Play Slime Volley
      </Title>
      <UiText x={28} y={92} size={15} opacity={0.75}>
        Host a room, then friends join with the code.
      </UiText>
      <Box x={28} y={112} w={W - 56}>
        <Button icon="plus" onClick={onCreate} disabled={busy} testId="btn-create">
          CREATE ROOM
        </Button>
      </Box>
      <span className="sheet__rule" style={{ left: 28, width: W / 2 - 70 - 28, top: 220.5 }} />
      <span className="sheet__rule" style={{ left: W / 2 + 70, width: W / 2 - 70 - 28, top: 220.5 }} />
      <UiText x={W / 2} y={228} size={15} weight={900} anchor="middle" opacity={0.6}>
        or join a friend
      </UiText>
      <Box x={28} y={252}>
        <CodeTiles code={code} width={56} height={70} gap={10} focusIndex={Math.min(code.length, ROOM_CODE_LENGTH - 1)} onTileClick={focus} />
        <input
          ref={input}
          className="code-input"
          aria-label="Room code"
          data-testid="code-input"
          value={code}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={ROOM_CODE_LENGTH}
          onChange={(e) => onCodeChange(sanitizeCode(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && complete && !busy) onJoin();
          }}
        />
      </Box>
      <Box x={W - 61 - 32} y={287 - 32}>
        <IconButton icon="qr" kind="brand" size={64} ariaLabel="Scan QR code" onClick={focus} />
      </Box>
      <Box x={28} y={346} w={W - 56}>
        <Button kind="brand" icon="link" onClick={onJoin} disabled={!complete || busy} testId="btn-join">
          JOIN ROOM
        </Button>
      </Box>
    </Sheet>
  );
}
