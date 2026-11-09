import { lazy, Suspense, useEffect, useState } from 'react';
import { installDebugHook } from '../game/debug-hook.js';
import { LocalGameSource, PRACTICE_AVATARS } from '../game/local-source.js';
import { parsePractice } from '../ui/deep-link.js';
import { computeMetrics } from '../ui/device-metrics.js';
import { finalResult } from '../ui/lobby-logic.js';
import { ArrangeScreen } from '../ui/screens/ArrangeScreen.js';
import type { MatchResult } from '../ui/screens/GameScreen.js';
import { LobbyScreen } from '../ui/screens/LobbyScreen.js';
import { ResultsScreen } from '../ui/screens/ResultsScreen.js';
import { readName } from '../ui/use-room.js';
import type { GamePlayProps, GamePracticeProps, GameScreens } from './types.js';

/** The Phaser screen is loaded on demand: the home screen and lobby never pull in Phaser. */
const GameScreen = lazy(() => import('../ui/screens/GameScreen.js').then((m) => ({ default: m.GameScreen })));

function Loading() {
  return <div className="game-screen" />;
}

/** Slime Volley match + results. Same screens and behaviour as before the arcade (task 8). */
function SlimePlay({ net, room, meId, myName, paused, online, onRematch, onLobby }: GamePlayProps) {
  const [result, setResult] = useState<MatchResult | null>(null);
  // A new match clears the previous result.
  useEffect(() => {
    if (room.phase === 'playing') setResult(null);
  }, [room.phase]);
  const me = room.players.find((p) => p.id === meId) ?? null;
  if (room.phase === 'results') {
    // room:state 'results' can arrive before the render tick releases matchEnd, so the
    // interpolated frame may still show the score before the last point (QA-2).
    const final = finalResult(net.game.latest(), result);
    const voters = room.players.filter((p) => p.connected).length;
    return (
      <ResultsScreen
        winner={final.winner}
        score={final.score}
        myTeam={me?.team ?? 0}
        votes={room.rematchVotes.length}
        voters={voters}
        voted={meId !== null && room.rematchVotes.includes(meId)}
        online={online}
        onRematch={onRematch}
        onLobby={onLobby}
      />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <GameScreen source={net.game} myName={me?.name ?? myName} players={room.players} paused={paused} roomCode={room.code} onResult={setResult} />
    </Suspense>
  );
}

/** `?practice=1[&to=N][&bot=0]`: you against the practice bot on an invisible second phone. */
function SlimePractice({ pxPerMm, params, onExit }: GamePracticeProps) {
  const opts = parsePractice(`https://mobop.app/?${params.toString()}`);
  const pointsToWin = opts.pointsToWin;
  const [source] = useState(() => {
    const m = computeMetrics(window.innerWidth, window.innerHeight, pxPerMm);
    return new LocalGameSource({ widthMm: m.widthMm, heightMm: m.heightMm, seed: 7, bot: opts.bot !== false, ...(pointsToWin !== undefined ? { pointsToWin } : {}) });
  });
  const [result, setResult] = useState<MatchResult | null>(null);
  const [showResults, setShowResults] = useState(false);
  useEffect(() => installDebugHook(source), [source]);
  useEffect(() => {
    if (!result) return;
    const t = window.setTimeout(() => setShowResults(true), 1500);
    return () => window.clearTimeout(t);
  }, [result]);

  if (showResults && result) {
    return (
      <ResultsScreen
        winner={result.winner}
        score={result.score}
        myTeam={0}
        votes={0}
        voters={1}
        voted={false}
        online
        onRematch={() => {
          source.restart();
          setResult(null);
          setShowResults(false);
        }}
        onLobby={onExit}
      />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <GameScreen source={source} myName={readName()} onResult={setResult} avatars={PRACTICE_AVATARS} {...(pointsToWin !== undefined ? { pointsToWin } : {})} />
    </Suspense>
  );
}

export const slimeVolleyScreens: GameScreens = {
  Lobby: LobbyScreen,
  Arrange: ArrangeScreen,
  Play: SlimePlay,
  Practice: SlimePractice,
};
