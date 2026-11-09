import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { GamePaused, RoomPlayer } from '@mobop/protocol';
import { POINTS_TO_WIN, type Team } from '@mobop/sim';
import type { GameStateSource, RenderFrame, TimedEvent } from '../../net/contract.js';
import { ASSETS, type AvatarId } from '../../assets/manifest.js';
import { GameCanvas } from '../../game/GameCanvas.js';
import { makeCamera } from '../../game/camera.js';
import { GOAL_PILL_WIDTH, GoalPill, ScorePill } from '../components/Hud.js';
import { Box, Title, UiText } from '../components/Layout.js';
import { Banner, BANNER_PAD, Panel, teamBannerTone } from '../components/Surfaces.js';
import { hudFromEvents, isFreshMatch, isStalePoint } from '../hud-logic.js';
import { avatarMap, namePillText, pauseDeadline, secondsUntil, teamName } from '../lobby-logic.js';
import { SCREEN } from '../tokens.js';

const W = SCREEN.width;
/** HUD refresh rate (the court itself renders every frame in Phaser). */
const HUD_MS = 100;

export interface MatchResult {
  winner: Team | null;
  score: [number, number];
}

export interface GameScreenProps {
  source: GameStateSource;
  myName: string;
  players?: readonly RoomPlayer[];
  paused?: GamePaused | null;
  /** Room code shown in the pause overlay, so a dropped player can rejoin by hand. */
  roomCode?: string;
  /** Called on matchEnd (and with the last frame as a fallback). */
  onResult?: (r: MatchResult) => void;
  /** Target score for the FIRST TO N pill (default POINTS_TO_WIN). */
  pointsToWin?: number;
  /** Slime avatar per player id when there is no room roster (practice). */
  avatars?: Readonly<Record<string, AvatarId>>;
}

function useViewport(): { w: number; h: number } {
  const [v, setV] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setV({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return v;
}

/** The gameplay screen: Phaser court + React HUD overlay (v2 gameplay mock: score pills and FIRST TO N). */
export function GameScreen({ source, myName, players, paused, roomCode, onResult, pointsToWin = POINTS_TO_WIN, avatars }: GameScreenProps) {
  const [frame, setFrame] = useState<RenderFrame | null>(null);
  /** Last released point event: drives the banner and the score until the polled frame catches up (QA-11). */
  const [point, setPoint] = useState<{ scorer: Team; tick: number; score: [number, number] } | null>(null);
  const [golden, setGolden] = useState<number>(0);
  const [now, setNow] = useState(() => performance.now());
  const vp = useViewport();

  useEffect(() => {
    const id = window.setInterval(() => {
      const t = performance.now();
      setNow(t);
      setFrame(source.sample(t));
    }, HUD_MS);
    return () => window.clearInterval(id);
  }, [source]);

  // BUG-1: drop a point mark left over from the previous match (rematch restarts ticks at 0).
  useEffect(() => {
    if (point && (isStalePoint(frame, point) || isFreshMatch(frame))) setPoint(null);
  }, [frame, point]);

  const onEvent = useCallback(
    (e: TimedEvent) => {
      const ev = e.event;
      if (ev.type === 'point') setPoint({ scorer: ev.scorer, tick: e.tick, score: [ev.score[0], ev.score[1]] });
      else if (ev.type === 'goldenPoint') setGolden(performance.now() + 2200);
      else if (ev.type === 'matchEnd') onResult?.({ winner: ev.winner, score: [ev.score[0], ev.score[1]] });
    },
    [onResult],
  );

  const court = source.court();
  const meId = source.localPlayerId();
  const idx = court ? Math.max(0, court.rects.findIndex((r) => r.playerId === meId)) : 0;
  const rect = court?.rects[idx] ?? null;
  const s = vp.w / W;
  const floorPx = useMemo(() => {
    if (!court || !rect) return vp.h - 100 * s;
    const cam = makeCamera(rect, vp.w, vp.h);
    return (court.floorY - cam.viewY) * cam.scale;
  }, [court, rect, vp.w, vp.h, s]);

  const hud = hudFromEvents(frame, point);
  const showPoint = hud.showPoint;
  const countdown = frame?.phase === 'countdown' && !frame.paused ? Math.ceil(frame.phaseTicks / 60) : 0;
  const nameOf = (id: string) => players?.find((p) => p.id === id)?.name ?? 'a player';
  const hudStyle = { '--hud-s': String(s) } as CSSProperties;
  const slimeAvatars = useMemo(() => avatars ?? avatarMap(players ?? []), [avatars, players]);

  return (
    <div className="game-screen" data-testid="screen-game">
      <GameCanvas source={source} avatars={slimeAvatars} onEvent={onEvent} />
      {showPoint && point ? <div className={`point-tint point-tint--${point.scorer === 0 ? 'coral' : 'cyan'}`} /> : null}
      <div className="hud-frame" style={hudStyle}>
        <Box x={20} y={40}>
          <ScorePill team={0} score={hud.score[0]} />
        </Box>
        <Box x={W - 104} y={40}>
          <ScorePill team={1} score={hud.score[1]} />
        </Box>
        <Box x={W / 2 - GOAL_PILL_WIDTH / 2} y={48}>
          <GoalPill pointsToWin={pointsToWin} />
        </Box>

        {showPoint && point ? (
          <>
            <Box x={W / 2 - 50} y={120} w={100}>
              <img className="art" src={point.scorer === 0 ? ASSETS.characters.pip.url : ASSETS.characters.splash.url} alt="" />
            </Box>
            <Box x={W / 2 - 135 - BANNER_PAD.x} y={230 - BANNER_PAD.top}>
              <Banner label={`POINT ${teamName(point.scorer).toUpperCase()}!`} width={270} size={34} tone={teamBannerTone(point.scorer)} />
            </Box>
            <Title x={point.scorer === 0 ? 62 : W - 62} y={172} size={40} fill="sunny-300" outline={5} drop={3}>
              +1
            </Title>
          </>
        ) : null}

        {golden > now ? (
          <Box x={W / 2 - 140 - BANNER_PAD.x} y={250 - BANNER_PAD.top}>
            <Banner label="GOLDEN POINT!" width={280} size={34} tone="sunny" />
          </Box>
        ) : null}

        {countdown > 0 ? (
          <Title x={W / 2} y={380} size={120} outline={10} drop={7}>
            {String(countdown)}
          </Title>
        ) : null}
      </div>

      <div className="name-pill" style={{ top: floorPx + 22 * s, left: 16 * s, transform: `scale(${s})` }} data-testid="name-pill">
        {namePillText(myName)}
      </div>

      {paused?.paused ? <PauseOverlay paused={paused} nameOf={nameOf} scale={s} {...(roomCode ? { roomCode } : {})} /> : null}
    </div>
  );
}

const PAUSE_TICK_MS = 250;

export function PauseOverlay({ paused, nameOf, scale, roomCode }: { paused: GamePaused; nameOf: (id: string) => string; scale: number; roomCode?: string }) {
  // A new deadline for every game:paused that changes who we wait for or the seconds left (QA-8).
  const key = `${paused.secondsLeft}|${paused.waitingFor.join(',')}`;
  const [deadline, setDeadline] = useState(() => ({ key, at: pauseDeadline(paused.secondsLeft, performance.now()) }));
  if (deadline.key !== key) setDeadline({ key, at: pauseDeadline(paused.secondsLeft, performance.now()) });
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), PAUSE_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  const left = secondsUntil(deadline.at, Math.max(now, performance.now()));
  const names = paused.waitingFor.map(nameOf).join(', ');
  return (
    <div className="pause-dim" data-testid="pause-overlay">
      <div className="hud-frame" style={{ '--hud-s': String(scale) } as CSSProperties}>
        <Panel style={{ position: 'absolute', left: 28, top: 300, width: W - 56, height: roomCode ? 200 : 170 }}>
          <Title x={(W - 56) / 2 - 3} y={58} size={34}>
            PAUSED
          </Title>
          <UiText x={(W - 56) / 2 - 3} y={100} size={17} weight={900} anchor="middle">
            {`Waiting for ${names || 'a player'}…`}
          </UiText>
          <UiText x={(W - 56) / 2 - 3} y={130} size={15} anchor="middle" opacity={0.75}>
            {`Seat held for ${left} s`}
          </UiText>
          {roomCode ? (
            <UiText x={(W - 56) / 2 - 3} y={166} size={15} weight={900} color="grape-500" anchor="middle" ls={1.5} testId="pause-room-code">
              {`ROOM CODE · ${roomCode}`}
            </UiText>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
