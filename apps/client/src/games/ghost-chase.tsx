import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { RoomPlayer } from '@mobop/protocol';
import { installChaseDebugHook } from '../game/chase-debug-hook.js';
import { debugHookEnabled } from '../game/debug-hook.js';
import { LocalChaseSource } from '../game/local-chase-source.js';
import type { ChaseStateSource, ChaseTimedEvent } from '../net/contract.js';
import { crashPhone, readLocalBest, recordLocalBest } from '../ui/chase-hud-logic.js';
import { computeMetrics } from '../ui/device-metrics.js';
import { ChaseArrangeScreen } from '../ui/screens/ChaseArrangeScreen.js';
import { ChaseOverScreen } from '../ui/screens/ChaseOverScreen.js';
import { LobbyScreen } from '../ui/screens/LobbyScreen.js';
import type { GameLobbyProps, GamePlayProps, GamePracticeProps, GameScreens } from './types.js';

/** Phaser is loaded on demand (the home screen, lobby and game over never pull it in). */
const ChaseGameScreen = lazy(() => import('../ui/screens/ChaseGameScreen.js').then((m) => ({ default: m.ChaseGameScreen })));

/**
 * The run ended (room phase `results`): the track stays up this long so every phone sees the crash
 * (rendered ~100 ms behind the server, then hit + death, ~0.9 s), then game over.
 */
export const CRASH_HOLD_MS = 1400;

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

function Loading() {
  return <div className="game-screen game-screen--chase" />;
}

function ChaseLobby(props: GameLobbyProps) {
  return <LobbyScreen {...props} layout="track" />;
}

/** Game over from the newest authoritative frame; records this phone's best once per run. */
function ChaseOver({ source, crashSlot, votes, voters, voted, online, onPlayAgain, onArcade }: { source: ChaseStateSource; crashSlot: number | null; votes: number; voters: number; voted: boolean; online: boolean; onPlayAgain: () => void; onArcade: () => void }) {
  const latest = source.latest();
  const distance = latest?.distance ?? 0;
  const [localBest] = useState(() => (latest?.phase === 'over' ? recordLocalBest(storage(), distance) : Math.max(readLocalBest(storage()), distance)));
  return (
    <ChaseOverScreen
      distanceMm={distance}
      roomBestMm={Math.max(latest?.best ?? 0, distance)}
      localBestMm={localBest}
      phone={crashPhone(latest, source.track(), crashSlot)}
      votes={votes}
      voters={voters}
      voted={voted}
      online={online}
      onPlayAgain={onPlayAgain}
      onArcade={onArcade}
    />
  );
}

/** Shows game over CRASH_HOLD_MS after `over` turns true (immediately when it was already over at mount). */
function useOverHold(over: boolean): boolean {
  const [shown, setShown] = useState(over);
  useEffect(() => {
    if (!over) {
      setShown(false);
      return;
    }
    if (shown) return;
    const t = window.setTimeout(() => setShown(true), CRASH_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [over, shown]);
  return over && shown;
}

function useCrashSlot(): [number | null, (e: ChaseTimedEvent) => void, () => void] {
  const ref = useRef<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const onEvent = useCallback((e: ChaseTimedEvent) => {
    if (e.event.type === 'crash' && ref.current === null) {
      ref.current = e.event.slot;
      setSlot(e.event.slot);
    }
  }, []);
  const reset = useCallback(() => {
    ref.current = null;
    setSlot(null);
  }, []);
  return [slot, onEvent, reset];
}

function ChasePlay({ net, room, meId, paused, online, onRematch, onArcade }: GamePlayProps) {
  const [crashSlot, onEvent, resetCrash] = useCrashSlot();
  const showOver = useOverHold(room.phase === 'results');
  useEffect(() => {
    if (room.phase === 'playing') resetCrash();
  }, [room.phase, resetCrash]);
  // `window.__mobopChase` only in builds made with VITE_DEBUG_HOOK=1, like `window.__mobop`.
  useEffect(() => (debugHookEnabled() ? installChaseDebugHook(net.chase) : undefined), [net]);

  if (showOver) {
    const voters = room.players.filter((p: RoomPlayer) => p.connected).length;
    return (
      <ChaseOver
        source={net.chase}
        crashSlot={crashSlot}
        votes={room.rematchVotes.length}
        voters={voters}
        voted={meId !== null && room.rematchVotes.includes(meId)}
        online={online}
        onPlayAgain={onRematch}
        onArcade={onArcade}
      />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <ChaseGameScreen source={net.chase} players={room.players} paused={paused} roomCode={room.code} onEvent={onEvent} />
    </Suspense>
  );
}

/** `?practice=chase`: solo Ghost Chase on this phone, the track loops onto itself. */
function ChasePractice({ pxPerMm, onExit }: GamePracticeProps) {
  const [source] = useState(() => {
    const m = computeMetrics(window.innerWidth, window.innerHeight, pxPerMm);
    return new LocalChaseSource({ widthMm: m.widthMm, heightMm: m.heightMm, seed: 11 });
  });
  const [over, setOver] = useState(false);
  const [run, setRun] = useState(0);
  const [crashSlot, onCrash, resetCrash] = useCrashSlot();
  const showOver = useOverHold(over);
  useEffect(() => installChaseDebugHook(source), [source]);
  const onEvent = useCallback(
    (e: ChaseTimedEvent) => {
      onCrash(e);
      if (e.event.type === 'runEnd') setOver(true);
    },
    [onCrash],
  );
  if (showOver) {
    return (
      <ChaseOver
        key={run}
        source={source}
        crashSlot={crashSlot}
        votes={0}
        voters={1}
        voted={false}
        online
        onPlayAgain={() => {
          source.restart();
          resetCrash();
          setOver(false);
          setRun((r) => r + 1);
        }}
        onArcade={onExit}
      />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <ChaseGameScreen key={run} source={source} onEvent={onEvent} />
    </Suspense>
  );
}

export const ghostChaseScreens: GameScreens = {
  Lobby: ChaseLobby,
  Arrange: ChaseArrangeScreen,
  Play: ChasePlay,
  Practice: ChasePractice,
};
