import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CarColour } from '@mobop/bash-sim';
import type { GamePaused, RoomPlayer } from '@mobop/protocol';
import { bumperBashAssets as A } from '../../assets/bumper-bash/manifest.js';
import { BashCanvas } from '../../game/BashCanvas.js';
import type { BashFrame, BashStateSource, BashTimedEvent } from '../../net/contract.js';
import { EMPTY_BASH_HUD, HUD_LAYOUT, tagWidth, bannerFor, bashHudState, leftText, sameBashHud, type BashBanner, type BashHudState, type HudTag } from '../bash-hud-logic.js';
import { startPoll } from '../chase-hud-logic.js';
import { CarChip, Hearts, bannerOf } from '../components/BashArt.js';
import { Box } from '../components/Layout.js';
import { DisplayText } from '../components/Text.js';
import { SCREEN } from '../tokens.js';
import { PauseOverlay } from './GameScreen.js';

const W = SCREEN.width;
/** HUD refresh (the arena itself renders every frame in Phaser). */
const HUD_MS = 100;

const COUNT_ART = { 3: A.count3, 2: A.count2, 1: A.count1, go: A.countGo } as const;

export interface BashGameScreenProps {
  source: BashStateSource;
  /** Player names by id (the room roster, or the practice names). */
  nameOf: (playerId: string) => string;
  players?: readonly RoomPlayer[];
  paused?: GamePaused | null;
  roomCode?: string;
  onEvent?: (e: BashTimedEvent) => void;
}

function useViewportWidth(): number {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function Tag({ t, w }: { t: HudTag; w: number }) {
  const h = HUD_LAYOUT.tagH;
  return (
    <span className={`bash-tag${t.out ? ' bash-tag--out' : t.you ? ' bash-tag--you' : ''}`} style={{ width: w, '--tag-h': `${h}px` } as CSSProperties} data-testid="bash-tag" data-out={t.out ? '1' : '0'} data-lives={t.lives}>
      <CarChip colour={t.colour} size={h - 7} out={t.out} />
      <span className="bash-tag__text">
        <span className="bash-tag__name">{t.name}</span>
        {t.out ? <span className="bash-tag__out">OUT</span> : <Hearts colour={t.colour} lives={t.lives} max={t.maxLives} size={12} />}
      </span>
    </span>
  );
}

function Clock() {
  return (
    <svg className="bash-timer__clock" width={16} height={16} viewBox="0 0 16 16" aria-hidden>
      <circle cx={8} cy={8} r={6} style={{ fill: 'none', stroke: 'var(--grape-500)', strokeWidth: 2.6 }} />
      <path d="M8 4.8V8.3L10.2 9.6" style={{ fill: 'none', stroke: 'var(--grape-500)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
    </svg>
  );
}

/** Top strip: one tag per car, then the timer (or OVERTIME) and "N LEFT" with one dot per car still in. */
export function BashHud({ hud }: { hud: BashHudState }) {
  const L = HUD_LAYOUT;
  const w = tagWidth(hud.tags.length);
  return (
    <>
      <div className="bash-hud__tags" style={{ top: L.tagTop }} data-testid="bash-tags">
        {hud.tags.map((t) => (
          <Tag key={t.playerId} t={t} w={w} />
        ))}
      </div>
      {hud.tags.length > 0 ? (
        <div className="bash-hud__row2" style={{ top: L.row2Top, '--row-h': `${L.rowH}px` } as CSSProperties}>
          {hud.overtime ? (
            <img src={A.overtimePill.url} alt="OVERTIME" height={L.rowH + 2} width={((L.rowH + 2) * A.overtimePill.width) / A.overtimePill.height} data-testid="bash-overtime" />
          ) : (
            <span className="bash-timer" data-testid="bash-timer">
              <Clock />
              <span className="bash-timer__digits">
                <DisplayText size={17} fill="grape-500" outline={0} drop={0}>
                  {hud.timer ?? '0:00'}
                </DisplayText>
              </span>
            </span>
          )}
          <span className="bash-left" data-testid="bash-left">
            <span className="bash-left__dots">
              {hud.left.map((c, i) => (
                <i key={`${c}-${i}`} className="bash-left__dot" style={{ background: `var(--car-${c}-base)` }} />
              ))}
            </span>
            {leftText(hud.left.length)}
          </span>
        </div>
      ) : null}
    </>
  );
}

/**
 * Bumper Bash gameplay: the Phaser arena (BashScene) plus a React HUD that polls the last drawn frame at 10 Hz
 * (no per-frame React renders), the elimination banner / KO note from events, and 3/2/1/GO.
 */
export function BashGameScreen({ source, nameOf, players, paused, roomCode, onEvent }: BashGameScreenProps) {
  const frameRef = useRef<BashFrame | null>(null);
  const [hud, setHud] = useState<BashHudState>(EMPTY_BASH_HUD);
  const [banner, setBanner] = useState<BashBanner | null>(null);
  const [note, setNote] = useState<BashBanner | null>(null);
  const s = useViewportWidth() / W;
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;

  useEffect(
    () =>
      startPoll(
        () => {
          const next = bashHudState(frameRef.current, (id) => nameRef.current(id), source.localPlayerId());
          setHud((h) => (sameBashHud(h, next) ? h : next));
          const now = performance.now();
          setBanner((b) => (b && b.until < now ? null : b));
          setNote((b) => (b && b.until < now ? null : b));
        },
        HUD_MS,
        { setInterval: (fn, ms) => window.setInterval(fn, ms), clearInterval: (id) => window.clearInterval(id as number) },
      ),
    [source],
  );

  const onFrame = useCallback((f: BashFrame | null) => {
    frameRef.current = f;
  }, []);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const handleEvent = useCallback((e: BashTimedEvent) => {
    const colourOf = (id: string): CarColour | null => frameRef.current?.cars.find((c) => c.playerId === id)?.colour ?? null;
    const b = bannerFor(e.event, colourOf, performance.now());
    if (b?.kind === 'out') setBanner(b);
    else if (b) setNote(b);
    onEventRef.current?.(e);
  }, []);

  const roster = players ?? [];
  const pauseName = (id: string) => roster.find((p) => p.id === id)?.name ?? nameOf(id);
  const count = hud.countdown;

  return (
    <div className="game-screen game-screen--bash" data-testid="screen-game" data-game="bumper-bash">
      <BashCanvas source={source} onFrame={onFrame} onEvent={handleEvent} />
      <div className="hud-frame" style={{ '--hud-s': String(s) } as CSSProperties}>
        <BashHud hud={hud} />
        {note ? (
          <span className="bash-ko-note" style={{ left: W / 2, top: 150, '--pop-x': '-50%' } as CSSProperties} data-testid="bash-ko-note">
            <DisplayText size={22} outline={2.6} drop={1.8}>
              {note.text}
            </DisplayText>
          </span>
        ) : null}
        {banner ? (
          <Box x={W / 2 - 190} y={250} w={380} h={100} className="bash-banner" testId="bash-out-banner">
            <img src={bannerOf(banner.colour)} alt="" />
            <span className="bash-banner__text">
              <DisplayText size={34} outline={4} drop={3}>
                {banner.text}
              </DisplayText>
            </span>
          </Box>
        ) : null}
        {count !== null ? (
          <Box x={W / 2 - 130} y={180} w={260} testId="bash-countdown">
            <img className="art" src={COUNT_ART[count].url} alt={count === 'go' ? 'GO' : String(count)} />
          </Box>
        ) : null}
      </div>
      {paused?.paused ? <PauseOverlay paused={paused} nameOf={pauseName} scale={s} {...(roomCode ? { roomCode } : {})} /> : null}
    </div>
  );
}
