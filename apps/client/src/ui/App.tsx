import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../assets/fonts.css';
import './components/components.css';
import './screens/screens.css';
import type { RoomState } from '@mobop/protocol';
import { JoinError } from '../net/contract.js';
import { installDebugHook } from '../game/debug-hook.js';
import { LocalGameSource } from '../game/local-source.js';
import { ToastStack } from './components/Toast.js';
import { useStageLayout } from './components/Stage.js';
import { joinUrl, parseJoinCode, parsePractice } from './deep-link.js';
import { computeMetrics, readPxPerMm, writePxPerMm } from './device-metrics.js';
import { rosterChanges } from './lobby-logic.js';
import { ArrangeScreen } from './screens/ArrangeScreen.js';
import { GameScreen, type MatchResult } from './screens/GameScreen.js';
import { LobbyScreen } from './screens/LobbyScreen.js';
import { MenuScreen } from './screens/MenuScreen.js';
import { PlaySheet } from './screens/PlaySheet.js';
import { ResultsScreen } from './screens/ResultsScreen.js';
import { HowToSheet, NameSheet, SettingsSheet } from './screens/Sheets.js';
import { getNetClient, readName, useRoom, writeName } from './use-room.js';
import { useToasts } from './use-toasts.js';
import type { ToastItem } from './components/Toast.js';

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** App shell: practice mode (`?practice=1`) or the online flow. */
export function App() {
  const practice = useMemo(() => parsePractice(window.location.href), []);
  return practice.practice ? <PracticeApp {...(practice.pointsToWin !== undefined ? { pointsToWin: practice.pointsToWin } : {})} bot={practice.bot !== false} /> : <OnlineApp />;
}

/** Toasts and connection notices, drawn above every screen at the stage scale. */
function TopLayer({ items }: { items: readonly ToastItem[] }) {
  const { scale, extraTop } = useStageLayout();
  return (
    <div className="top-layer" style={{ top: extraTop, transform: `translateX(-50%) scale(${scale})` }}>
      <ToastStack items={items} />
    </div>
  );
}

const JOIN_ERRORS: Record<string, string> = {
  not_found: 'No room with that code.',
  full: 'That room is full.',
  in_game: 'That room is already playing.',
  timeout: 'The server did not answer. Try again.',
  offline: "Can't reach the game server.",
  invalid: 'Check the code and your name.',
};

type SheetId = 'none' | 'play' | 'name' | 'settings' | 'howto';

function OnlineApp() {
  const net = getNetClient();
  const view = useRoom();
  const deepCode = useMemo(() => parseJoinCode(window.location.href), []);
  const [sheet, setSheet] = useState<SheetId>(deepCode ? 'play' : 'none');
  const [code, setCode] = useState(deepCode ?? '');
  const [name, setName] = useState(readName);
  const [pending, setPending] = useState<'create' | 'join' | null>(null);
  const [busy, setBusy] = useState(false);
  const [pxPerMm, setPxPerMm] = useState(() => readPxPerMm(storage()));
  const [sound, setSound] = useState(true);
  const [result, setResult] = useState<MatchResult | null>(null);
  const { toasts, push } = useToasts();
  const online = view.status === 'connected';
  const session = view.session;
  const room = view.room;
  const meId = session?.playerId ?? null;
  const me = room?.players.find((p) => p.id === meId) ?? null;

  // Physical screen size: on join, on reconnect, on resize and after calibration.
  useEffect(() => {
    if (!session || view.status !== 'connected') return;
    const send = () => net.sendDevice(computeMetrics(window.innerWidth, window.innerHeight, pxPerMm));
    send();
    window.addEventListener('resize', send);
    return () => window.removeEventListener('resize', send);
  }, [net, session, view.status, pxPerMm]);

  // Join / leave toasts.
  const prevRoom = useRef<RoomState | null>(null);
  useEffect(() => {
    if (room) {
      const { joined, left } = rosterChanges(prevRoom.current, room);
      for (const p of joined) if (p.id !== meId) push({ text: `${p.name} joined the room!`, avatar: p.avatar, team: p.team });
      for (const p of left) push({ text: `${p.name} left the room.`, avatar: p.avatar, team: p.team });
    }
    prevRoom.current = room;
  }, [room, meId, push]);

  useEffect(() => {
    if (view.lastError) push({ text: view.lastError.message, error: true });
  }, [view.lastError, push]);

  // A new match clears the previous result.
  const prevPhase = useRef(room?.phase);
  useEffect(() => {
    if (room?.phase === 'playing' && prevPhase.current !== 'playing') setResult(null);
    prevPhase.current = room?.phase;
  }, [room?.phase]);

  useEffect(() => (import.meta.env.DEV ? installDebugHook(net.game) : undefined), [net]);

  const run = useCallback(
    async (action: 'create' | 'join', who: string) => {
      setBusy(true);
      try {
        if (action === 'create') await net.createRoom(who);
        else await net.joinRoom(code, who);
        setSheet('none');
      } catch (e) {
        const key = e instanceof JoinError ? e.code : 'offline';
        push({ text: JOIN_ERRORS[key] ?? JOIN_ERRORS.offline!, error: true });
      } finally {
        setBusy(false);
      }
    },
    [net, code, push],
  );

  const withName = (action: 'create' | 'join') => {
    if (!name) {
      setPending(action);
      setSheet('name');
    } else void run(action, name);
  };

  const share = async () => {
    if (!room) return;
    const url = joinUrl(room.code);
    try {
      if (navigator.share) await navigator.share({ title: 'Play Slime Volley with me', url });
      else {
        await navigator.clipboard.writeText(url);
        push({ text: 'Room link copied!' });
      }
    } catch {
      // share sheet dismissed
    }
  };

  let screen;
  if (session && room && room.phase === 'lobby') {
    screen = (
      <LobbyScreen
        room={room}
        meId={meId}
        online={online}
        onLeave={() => net.leaveRoom()}
        onShare={() => void share()}
        onReady={(r) => net.setReady(r)}
        onTeam={(t) => net.setTeam(t)}
        onStart={() => net.startGame()}
      />
    );
  } else if (session && room && room.phase === 'arranging') {
    screen = <ArrangeScreen room={room} meId={meId} online={online} onPlaced={() => net.confirmPlaced()} />;
  } else if (session && room && room.phase === 'playing') {
    screen = <GameScreen source={net.game} myName={me?.name ?? name} players={room.players} paused={view.paused} onResult={setResult} />;
  } else if (session && room && room.phase === 'results') {
    const last = net.game.sample(performance.now());
    const final = result ?? { winner: last?.winner ?? null, score: last?.score ?? [0, 0] };
    const voters = room.players.filter((p) => p.connected).length;
    screen = (
      <ResultsScreen
        winner={final.winner}
        score={final.score}
        myTeam={me?.team ?? 0}
        votes={room.rematchVotes.length}
        voters={voters}
        voted={meId !== null && room.rematchVotes.includes(meId)}
        online={online}
        onRematch={() => net.voteRematch()}
        onLobby={() => net.backToLobby()}
      />
    );
  } else {
    let overlay = null;
    if (sheet === 'play') {
      overlay = (
        <PlaySheet code={code} onCodeChange={setCode} onCreate={() => withName('create')} onJoin={() => withName('join')} onDismiss={() => setSheet('none')} busy={busy} autoFocus={Boolean(deepCode)} />
      );
    } else if (sheet === 'name') {
      overlay = (
        <NameSheet
          initial={name}
          onDismiss={() => setSheet('play')}
          onDone={(n) => {
            writeName(n);
            setName(n);
            const action = pending;
            setPending(null);
            setSheet('play');
            if (action) void run(action, n);
          }}
        />
      );
    } else if (sheet === 'settings') {
      overlay = (
        <SettingsSheet
          name={name}
          pxPerMm={pxPerMm}
          onName={(n) => {
            writeName(n);
            setName(n);
          }}
          onPxPerMm={(v) => {
            writePxPerMm(storage(), v);
            setPxPerMm(v);
          }}
          onDismiss={() => setSheet('none')}
        />
      );
    } else if (sheet === 'howto') {
      overlay = <HowToSheet onDismiss={() => setSheet('none')} />;
    }
    screen = (
      <MenuScreen onPlay={() => setSheet('play')} onSettings={() => setSheet('settings')} onHowTo={() => setSheet('howto')} soundOn={sound} onToggleSound={() => setSound((s) => !s)}>
        {overlay}
      </MenuScreen>
    );
  }

  const notice: ToastItem[] =
    session && (view.status === 'reconnecting' || view.status === 'offline')
      ? [{ id: -1, text: view.status === 'offline' ? 'Offline · rejoin from the menu' : 'Reconnecting…', error: true }]
      : [];

  return (
    <>
      {screen}
      <TopLayer items={[...notice, ...toasts]} />
      {session && view.status === 'offline' ? (
        <button type="button" className="rejoin" onClick={() => void net.joinRoom(session.code, me?.name ?? name).catch(() => net.leaveRoom())}>
          REJOIN
        </button>
      ) : null}
    </>
  );
}

function PracticeApp({ pointsToWin, bot }: { pointsToWin?: number; bot: boolean }) {
  const [source] = useState(() => {
    const m = computeMetrics(window.innerWidth, window.innerHeight, readPxPerMm(storage()));
    return new LocalGameSource({ widthMm: m.widthMm, heightMm: m.heightMm, seed: 7, bot, ...(pointsToWin !== undefined ? { pointsToWin } : {}) });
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
        onLobby={() => window.location.assign('/')}
      />
    );
  }
  return <GameScreen source={source} myName={readName() || 'You'} onResult={setResult} />;
}
