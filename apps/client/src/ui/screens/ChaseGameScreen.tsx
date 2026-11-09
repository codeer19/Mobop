import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GamePaused, RoomPlayer } from '@mobop/protocol';
import { ghostChaseAssets as A } from '../../assets/ghost-chase/manifest.js';
import { ChaseCanvas } from '../../game/ChaseCanvas.js';
import type { ChaseFrame, ChaseStateSource, ChaseTimedEvent } from '../../net/contract.js';
import { EMPTY_HUD, hudState, sameHud, startPoll, type HudState } from '../chase-hud-logic.js';
import { Box } from '../components/Layout.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';
import { PauseOverlay } from './GameScreen.js';

const W = SCREEN.width;
/** HUD refresh (the track itself renders every frame in Phaser). */
const HUD_MS = 100;

export interface ChaseGameScreenProps {
  source: ChaseStateSource;
  players?: readonly RoomPlayer[];
  paused?: GamePaused | null;
  roomCode?: string;
  onEvent?: (e: ChaseTimedEvent) => void;
}

const COUNT_ART = { 3: A.count3, 2: A.count2, 1: A.count1, go: A.countGo } as const;

function useViewportWidth(): number {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

/**
 * Ghost Chase gameplay: the Phaser track (ChaseScene) plus a React HUD that polls the last drawn frame at
 * 10 Hz (no per-frame React renders): distance pill, lantern badge and glow on the phone in control,
 * NEXT UP pill and edge on the next phone, 3/2/1/GO.
 */
export function ChaseGameScreen({ source, players, paused, roomCode, onEvent }: ChaseGameScreenProps) {
  const frameRef = useRef<ChaseFrame | null>(null);
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const s = useViewportWidth() / W;

  useEffect(
    () =>
      startPoll(
        () => {
          const track = source.track();
          const next = hudState(frameRef.current, source.localSlot(), track?.rects.length ?? 1);
          setHud((h) => (sameHud(h, next) ? h : next));
        },
        HUD_MS,
        { setInterval: (fn, ms) => window.setInterval(fn, ms), clearInterval: (id) => window.clearInterval(id as number) },
      ),
    [source],
  );

  const onFrame = useCallback((f: ChaseFrame | null) => {
    frameRef.current = f;
  }, []);
  const nameOf = (id: string) => players?.find((p) => p.id === id)?.name ?? 'a player';
  const hudStyle = { '--hud-s': String(s) } as CSSProperties;
  const count = hud.countdown;

  return (
    <div className="game-screen game-screen--chase" data-testid="screen-game" data-game="ghost-chase">
      <ChaseCanvas source={source} onFrame={onFrame} {...(onEvent ? { onEvent } : {})} />
      {hud.active ? <img className="chase-overlay" src={A.hudActivePhoneGlow390x844.url} alt="" data-testid="chase-active-glow" /> : null}
      {hud.nextUp ? <img className="chase-overlay" src={A.hudNextUpEdge390x844.url} alt="" data-testid="chase-next-up-edge" /> : null}
      <div className="hud-frame" style={hudStyle}>
        <Box x={W / 2 - 86} y={44} w={172} h={56} className="chase-pill" testId="chase-distance">
          <img className="art" src={A.hudDistancePill.url} alt="" />
          <span className="chase-pill__digits">
            <DisplayText size={28} fill="grape-500" outline={0} drop={0}>
              {hud.digits}
            </DisplayText>
          </span>
          <span className="chase-pill__unit">m</span>
        </Box>
        {hud.active ? (
          <Box x={16} y={38} w={56} testId="chase-active">
            <img className="art" src={A.hudActiveLanternBadge.url} alt="You have the ghost" />
          </Box>
        ) : null}
        {hud.nextUp ? (
          <Box x={W / 2 - 77} y={108} w={154} testId="chase-next-up">
            <img className="art" src={A.hudNextUpPill.url} alt="Next up" />
          </Box>
        ) : null}
        {count !== null ? (
          <Box x={W / 2 - 130} y={300} w={260} testId="chase-countdown">
            <img className="art" src={COUNT_ART[count].url} alt={count === 'go' ? 'GO' : String(count)} />
          </Box>
        ) : null}
      </div>
      {paused?.paused ? <PauseOverlay paused={paused} nameOf={nameOf} scale={s} {...(roomCode ? { roomCode } : {})} /> : null}
    </div>
  );
}
