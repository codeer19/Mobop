import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { RoomPlayer } from '@mobop/protocol';
import { installBashDebugHook } from '../game/bash-debug-hook.js';
import { debugHookEnabled } from '../game/debug-hook.js';
import { LocalBashSource, PRACTICE_BASH_ID, PRACTICE_BOT_NAMES, botId } from '../game/local-bash-source.js';
import type { BashStateSource, BashTimedEvent } from '../net/contract.js';
import { bashResults, type NameOf } from '../ui/bash-hud-logic.js';
import { parsePractice } from '../ui/deep-link.js';
import { computeMetrics } from '../ui/device-metrics.js';
import { BashArrangeScreen } from '../ui/screens/BashArrangeScreen.js';
import { BashLobbyScreen } from '../ui/screens/BashLobbyScreen.js';
import { BashResultsScreen } from '../ui/screens/BashResultsScreen.js';
import { readName } from '../ui/use-room.js';
import type { GamePlayProps, GamePracticeProps, GameScreens } from './types.js';

/** Phaser is loaded on demand (the home screen, lobby and results never pull it in). */
const BashGameScreen = lazy(() => import('../ui/screens/BashGameScreen.js').then((m) => ({ default: m.BashGameScreen })));

/**
 * The match ended (room phase `results`): the arena stays up this long so every phone sees the last knockout
 * (rendered ~100 ms behind the server, then the KO burst and the fall, ~0.8 s), then the results.
 */
export const RESULTS_HOLD_MS = 1300;

function Loading() {
  return <div className="game-screen game-screen--bash" />;
}

/** Shows the results RESULTS_HOLD_MS after `over` turns true (immediately when it was already over at mount). */
function useOverHold(over: boolean): boolean {
  const [shown, setShown] = useState(over);
  useEffect(() => {
    if (!over) {
      setShown(false);
      return;
    }
    if (shown) return;
    const t = window.setTimeout(() => setShown(true), RESULTS_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [over, shown]);
  return over && shown;
}

function rosterNames(players: readonly RoomPlayer[]): NameOf {
  return (id) => players.find((p) => p.id === id)?.name ?? 'Driver';
}

function BashResultsFrom({ source, nameOf, votes, voters, voted, online, onPlayAgain, onArcade }: { source: BashStateSource; nameOf: NameOf; votes: number; voters: number; voted: boolean; online: boolean; onPlayAgain: () => void; onArcade: () => void }) {
  // latest(): the newest authoritative state, so every phone shows the same winner, ranking and KOs
  const results = bashResults(source.latest(), nameOf, source.localPlayerId());
  return <BashResultsScreen results={results} votes={votes} voters={voters} voted={voted} online={online} onPlayAgain={onPlayAgain} onArcade={onArcade} />;
}

function BashPlay({ net, room, meId, paused, online, onRematch, onArcade }: GamePlayProps) {
  const showResults = useOverHold(room.phase === 'results');
  const nameOf = useMemo(() => rosterNames(room.players), [room.players]);
  // `window.__mobopBash` only in builds made with VITE_DEBUG_HOOK=1, like `window.__mobop`.
  useEffect(() => (debugHookEnabled() ? installBashDebugHook(net.bash) : undefined), [net]);
  if (showResults) {
    const voters = room.players.filter((p) => p.connected).length;
    return (
      <BashResultsFrom
        source={net.bash}
        nameOf={nameOf}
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
      <BashGameScreen source={net.bash} nameOf={nameOf} players={room.players} paused={paused} roomCode={room.code} />
    </Suspense>
  );
}

/** `?practice=bash[&bots=N]`: solo on this phone against 1..3 bot cars. */
function BashPractice({ pxPerMm, params, onExit }: GamePracticeProps) {
  const opts = parsePractice(`https://mobop.app/?${params.toString()}`);
  const [source] = useState(() => {
    const m = computeMetrics(window.innerWidth, window.innerHeight, pxPerMm);
    const secs = Number.parseInt(params.get('secs') ?? '', 10);
    return new LocalBashSource({ widthMm: m.widthMm, heightMm: m.heightMm, bots: opts.bots ?? 2, seed: 5, ...(secs >= 5 && secs <= 600 ? { matchSeconds: secs } : {}) });
  });
  const [over, setOver] = useState(false);
  const [run, setRun] = useState(0);
  const showResults = useOverHold(over);
  useEffect(() => installBashDebugHook(source), [source]);
  const nameOf = useCallback<NameOf>((id) => {
    if (id === PRACTICE_BASH_ID) return readName() || 'You';
    const i = [0, 1, 2].find((k) => botId(k) === id);
    return i !== undefined ? PRACTICE_BOT_NAMES[i]! : 'Bot';
  }, []);
  const onEvent = useCallback((e: BashTimedEvent) => {
    if (e.event.type === 'matchEnd') setOver(true);
  }, []);
  if (showResults) {
    return (
      <BashResultsFrom
        key={run}
        source={source}
        nameOf={nameOf}
        votes={0}
        voters={1}
        voted={false}
        online
        onPlayAgain={() => {
          source.restart();
          setOver(false);
          setRun((r) => r + 1);
        }}
        onArcade={onExit}
      />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <BashGameScreen key={run} source={source} nameOf={nameOf} onEvent={onEvent} />
    </Suspense>
  );
}

export const bumperBashScreens: GameScreens = {
  Lobby: BashLobbyScreen,
  Arrange: BashArrangeScreen,
  Play: BashPlay,
  Practice: BashPractice,
};
