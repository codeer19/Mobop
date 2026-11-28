import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import '../assets/fonts.css';
import './components/components.css';
import './screens/screens.css';
import './screens/arcade.css';
import './screens/bash.css';
import { bumperBashAssets } from '../assets/bumper-bash/manifest.js';
import type { RoomState } from '@mobop/protocol';
import { JoinError, type NetClient } from '../net/contract.js';
import { debugHookEnabled, installDebugHook } from '../game/debug-hook.js';
import { readSound, sfx, writeSound } from '../game/sfx.js';
import { gameFor } from '../games/catalog.js';
import { GAMES } from '../games/registry.js';
import { ToastStack } from './components/Toast.js';
import { useStageLayout } from './components/Stage.js';
import { SERVER_URL_PARAM, checkServer, getServerUrl, joinLinkFor, normalizeServerUrl } from '../net/index.js';
import { parseJoinCode, parsePractice } from './deep-link.js';
import { canUseDetected, clearPxPerMm, computeMetrics, effectivePxPerMm, readStoredPxPerMm, writePxPerMm } from './device-metrics.js';
import { planScannedJoin, playSheetTitle, roomAction, routeFor, type PlayTarget } from './home-logic.js';
import type { JoinQr } from './join-qr.js';
import { SCAN_ERROR_TEXT } from './qr-scanner.js';
import { QrScanner } from './screens/QrScanner.js';
import { hasTeams, rosterChanges, rosterToastsAllowed, type ScreenKey } from './lobby-logic.js';
import { useNativePxPerMm } from './native-metrics.js';
import { GhostFrame } from './components/ChaseArt.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { PlaySheet } from './screens/PlaySheet.js';
import { HowToSheet, NameSheet, SettingsSheet } from './screens/Sheets.js';
import { changeServer, getNetClient, readName, useRoom, writeName } from './use-room.js';
import { useToasts } from './use-toasts.js';
import type { ToastItem } from './components/Toast.js';

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** App shell: solo practice (`?practice=1` Slime Volley, `?practice=chase` Ghost Chase) or the online arcade. */
export function App() {
  const practice = useMemo(() => parsePractice(window.location.href), []);
  return practice.practice ? <PracticeApp gameId={practice.game ?? 'slime-volley'} /> : <OnlineApp />;
}

/** `?server=` was in the address at page load (read before net consumes and strips it). */
const SERVER_FROM_LINK = (() => {
  try {
    return new URL(window.location.href).searchParams.has(SERVER_URL_PARAM);
  } catch {
    return false;
  }
})();

/** Toasts and connection notices: a 390 x 844 frame placed exactly like the stage frame, above everything. */
function TopLayer({ items }: { items: readonly ToastItem[] }) {
  const { scale, extraTop, extraBottom } = useStageLayout();
  const style = { '--stage-scale': String(scale), top: `calc(50% + ${(extraTop - extraBottom) / 2}px)` } as CSSProperties;
  return (
    <div className="top-layer" style={style}>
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

type SheetId = 'none' | 'play' | 'name' | 'settings' | 'howto' | 'scan';

/** Art peeking over a game's play sheet: Bloop for Slime Volley (default), the ghost for Ghost Chase. */
function sheetPeek(gameId: string | null): ReactNode | undefined {
  if (gameId === 'ghost-chase') return <GhostFrame size={176} style={{ marginTop: -14 }} />;
  if (gameId === 'bumper-bash') return <img src={bumperBashAssets.carRed.url} alt="" width={156} height={156} style={{ display: 'block', margin: '-6px auto 0', transform: 'rotate(-90deg)' }} />;
  return undefined;
}

function OnlineApp() {
  // null until a game server is known (APK first run); recreated when the server changes.
  const net = getNetClient();
  const view = useRoom();
  const deepCode = useMemo(() => parseJoinCode(window.location.href), []);
  const [sheet, setSheet] = useState<SheetId>(() => (deepCode ? (net ? 'play' : 'settings') : 'none'));
  /** The play sheet's game; null = join only (a join link: the room decides the game). */
  const [target, setTarget] = useState<PlayTarget>({ gameId: null });
  /** Settings was opened because no server is known: focus the server field, then continue to PLAY. */
  const [serverPrompt, setServerPrompt] = useState(() => Boolean(deepCode) && !net);
  const [code, setCode] = useState(deepCode ?? '');
  /** Where CANCEL in the QR scanner goes back to (the play sheet or the home screen). */
  const [scanFrom, setScanFrom] = useState<'none' | 'play'>('none');
  /** "Enter code instead" (or a camera error): the play sheet focuses its code field. */
  const [focusCode, setFocusCode] = useState(false);
  const [name, setName] = useState(readName);
  const [pending, setPending] = useState<'create' | 'join' | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [manualPxPerMm, setManualPxPerMm] = useState(() => readStoredPxPerMm(storage()));
  const detectedPxPerMm = useNativePxPerMm();
  const pxPerMm = effectivePxPerMm(manualPxPerMm, detectedPxPerMm ?? null);
  const [sound, setSound] = useState(() => readSound(storage()));
  const { toasts, push, clearRoster } = useToasts();
  const online = view.status === 'connected';
  const session = view.session;
  const room = view.room;
  const meId = session?.playerId ?? null;
  const me = room?.players.find((p) => p.id === meId) ?? null;
  const route = routeFor(GAMES, net !== null, session, room);
  const screenKey: ScreenKey = route.kind === 'room' ? route.phase : 'menu';

  // App start (and each new server): reclaim a held seat from storage (QA-1). A join link is handled
  // by joinRoom instead, which reuses a stored seat token for that code. The room's gameId then routes it.
  const [restoring, setRestoring] = useState(false);
  // One restore per client, shared by effect re-runs (StrictMode mounts effects twice in dev).
  const restore = useRef<{ net: NetClient; done: Promise<unknown> } | null>(null);
  useEffect(() => {
    if (!net || deepCode) return;
    if (restore.current?.net !== net) restore.current = { net, done: net.restoreSession().catch(() => null) };
    let live = true;
    setRestoring(true);
    void restore.current.done.finally(() => {
      if (live) setRestoring(false);
    });
    return () => {
      live = false;
      setRestoring(false);
    };
  }, [net, deepCode]);

  // Physical screen size: on join, on reconnect, on resize and after calibration (once native detection is done).
  useEffect(() => {
    if (!net || !session || view.status !== 'connected' || detectedPxPerMm === undefined) return;
    const send = () => net.sendDevice(computeMetrics(window.innerWidth, window.innerHeight, pxPerMm));
    send();
    window.addEventListener('resize', send);
    return () => window.removeEventListener('resize', send);
  }, [net, session, view.status, pxPerMm, detectedPxPerMm]);

  // A `?server=` link was opened: net stored it; confirm it to the player.
  useEffect(() => {
    const url = getServerUrl();
    if (SERVER_FROM_LINK && url) push({ text: `Game server: ${url.replace(/^https?:\/\//, '')}` });
  }, [push]);

  const askForServer = useCallback(() => {
    setServerPrompt(true);
    setSheet('settings');
  }, []);

  const saveServer = useCallback(
    async (raw: string): Promise<boolean> => {
      if (!raw.trim()) {
        changeServer(null);
        return true;
      }
      const url = normalizeServerUrl(raw);
      if (!url) {
        push({ text: 'That is not a server address.', error: true });
        return false;
      }
      const ok = await checkServer(url);
      if (ok) {
        changeServer(url);
        push({ text: 'Game server found!' });
      } else push({ text: `Can't reach ${url.replace(/^https?:\/\//, '')}`, error: true });
      return ok;
    },
    [push],
  );

  // Join / leave toasts: only during the match and on results (QA-3); the lobby list and the
  // arrange screen already show the roster.
  const prevRoom = useRef<RoomState | null>(null);
  useEffect(() => {
    if (room && rosterToastsAllowed(room.phase)) {
      const { joined, left } = rosterChanges(prevRoom.current, room);
      const teams = hasTeams(room);
      for (const p of joined) if (p.id !== meId) push({ text: `${p.name} joined the room!`, avatar: p.avatar, ...(teams ? { team: p.team } : {}), roster: true });
      for (const p of left) push({ text: `${p.name} left the room.`, avatar: p.avatar, ...(teams ? { team: p.team } : {}), roster: true });
    }
    prevRoom.current = room;
  }, [room, meId, push]);

  // A screen change drops queued roster toasts: they describe the screen we just left.
  const prevScreen = useRef(screenKey);
  useEffect(() => {
    if (prevScreen.current !== screenKey) clearRoster();
    prevScreen.current = screenKey;
  }, [screenKey, clearRoster]);

  useEffect(() => {
    if (view.lastError) push({ text: view.lastError.message, error: true });
  }, [view.lastError, push]);

  // `window.__mobop` only in builds made with VITE_DEBUG_HOOK=1 (QA-10), never because of DEV.
  useEffect(() => (debugHookEnabled() && net ? installDebugHook(net.game) : undefined), [net]);

  const run = useCallback(
    async (action: 'create' | 'join', who: string, codeArg?: string) => {
      // Read the client now, not from this render: a scanned QR may have just switched the server.
      const client = getNetClient();
      if (!client) {
        askForServer();
        return;
      }
      // `busy` disables CREATE ROOM / JOIN ROOM (and Enter) while the server answers; the ref also
      // drops a second tap that lands before React has re-rendered the disabled button (QA-15).
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      try {
        await roomAction(client, action, who, codeArg ?? code, target);
        setSheet('none');
      } catch (e) {
        const key = e instanceof JoinError ? e.code : 'offline';
        push({ text: JOIN_ERRORS[key] ?? JOIN_ERRORS.offline!, error: true });
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [code, target, push, askForServer],
  );

  const withName = (action: 'create' | 'join', codeArg?: string) => {
    if (!name) {
      // the name sheet's LET'S GO runs later, with `code` state already set
      setPending(action);
      setSheet('name');
    } else void run(action, name, codeArg);
  };

  const openScanner = (from: 'none' | 'play') => {
    setScanFrom(from);
    setFocusCode(false);
    setSheet('scan');
  };

  /** Code entry instead of the camera (link, or the camera could not start). */
  const enterCode = () => {
    if (scanFrom === 'none') setTarget({ gameId: null });
    setFocusCode(true);
    if (getServerUrl() === null) askForServer();
    else setSheet('play');
  };

  const onScanned = async (qr: JoinQr) => {
    setCode(qr.code);
    if (scanFrom === 'none') setTarget({ gameId: null });
    setFocusCode(false);
    setSheet('play');
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    let plan;
    try {
      plan = await planScannedJoin(qr, getServerUrl(), checkServer);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    if (plan.kind === 'no_server') {
      askForServer();
      return;
    }
    if (plan.kind === 'unreachable') {
      push({ text: `Can't reach ${plan.url.replace(/^https?:\/\//, '')}`, error: true });
      // Leave the code in the play sheet: JOIN ROOM tries the configured server, or Settings asks for one.
      if (!plan.fallback) askForServer();
      return;
    }
    if (plan.switchTo !== null) {
      changeServer(plan.switchTo);
      push({ text: `Game server: ${plan.switchTo.replace(/^https?:\/\//, '')}` });
    }
    withName('join', plan.code);
  };

  const leave = useCallback(() => {
    net?.leaveRoom();
    setSheet('none');
  }, [net]);

  let screen;
  if (route.kind === 'room' && net && session && room) {
    const screens = route.game.screens!;
    const share = async () => {
      const url = joinLinkFor(room.code);
      try {
        if (navigator.share) await navigator.share({ title: route.game.shareTitle, url });
        else {
          await navigator.clipboard.writeText(url);
          push({ text: 'Room link copied!' });
        }
      } catch {
        // share sheet dismissed
      }
    };
    if (route.screen === 'Lobby') {
      screen = <screens.Lobby room={room} meId={meId} online={online} onLeave={leave} onShare={() => void share()} onReady={(r) => net.setReady(r)} onStart={() => net.startGame()} />;
    } else if (route.screen === 'Arrange') {
      screen = <screens.Arrange room={room} meId={meId} online={online} onPlaced={() => net.confirmPlaced()} onBack={() => net.backToLobby()} />;
    } else {
      screen = (
        <screens.Play
          net={net}
          room={room}
          meId={meId}
          myName={me?.name ?? name}
          paused={view.paused}
          online={online}
          onRematch={() => net.voteRematch()}
          onLobby={() => net.backToLobby()}
          onArcade={leave}
        />
      );
    }
  } else {
    let overlay = null;
    if (sheet === 'play') {
      overlay = (
        <PlaySheet
          code={code}
          onCodeChange={setCode}
          onCreate={() => withName('create')}
          onJoin={() => withName('join')}
          onDismiss={() => setSheet('none')}
          busy={busy}
          autoFocus={focusCode || Boolean(deepCode) || target.gameId === null}
          title={playSheetTitle(GAMES, target)}
          mode={target.gameId === null ? 'join' : 'full'}
          peek={sheetPeek(target.gameId)}
          onScan={() => openScanner('play')}
        />
      );
    } else if (sheet === 'scan') {
      overlay = (
        <QrScanner
          onResult={(qr) => void onScanned(qr)}
          onError={(e) => {
            push({ text: SCAN_ERROR_TEXT[e], error: true });
            enterCode();
          }}
          onCancel={() => setSheet(scanFrom)}
          onEnterCode={enterCode}
        />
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
          detectedPxPerMm={detectedPxPerMm ?? null}
          manualPxPerMm={manualPxPerMm !== null}
          serverUrl={getServerUrl()}
          serverPrompt={serverPrompt}
          onName={(n) => {
            writeName(n);
            setName(n);
          }}
          onPxPerMm={(v) => {
            writePxPerMm(storage(), v);
            setManualPxPerMm(v);
          }}
          {...(canUseDetected(manualPxPerMm, detectedPxPerMm ?? null)
            ? {
                onUseDetected: () => {
                  clearPxPerMm(storage());
                  setManualPxPerMm(null);
                },
              }
            : {})}
          onServer={saveServer}
          onDismiss={() => {
            // Opened from PLAY without a server: continue to the play sheet once one is set.
            const next = serverPrompt && getServerUrl() !== null ? 'play' : 'none';
            setServerPrompt(false);
            setSheet(next);
          }}
        />
      );
    } else if (sheet === 'howto') {
      overlay = <HowToSheet sections={GAMES.filter((g) => g.status === 'available').map((g) => ({ name: g.name, lines: g.howTo }))} onDismiss={() => setSheet('none')} />;
    }
    const openPlay = (gameId: string | null) => {
      setTarget({ gameId });
      if (getServerUrl() === null) askForServer();
      else setSheet('play');
    };
    screen = (
      <HomeScreen
        games={GAMES}
        onPlay={(id) => openPlay(id)}
        onJoinCode={() => {
          // A room QR can name its own game server, so the scanner opens even before one is configured.
          setTarget({ gameId: null });
          openScanner('none');
        }}
        rejoining={restoring}
        room={room && session ? { code: room.code, phones: room.players.length } : null}
        onSettings={() => setSheet('settings')}
        onHowTo={() => setSheet('howto')}
        soundOn={sound}
        onToggleSound={() => {
          const next = !sound;
          writeSound(storage(), next);
          setSound(next);
          // the toggle tap is a user gesture: unlock audio for the game now
          if (next) sfx.unlock();
        }}
      >
        {overlay}
      </HomeScreen>
    );
  }

  const notice: ToastItem[] =
    session && (view.status === 'reconnecting' || view.status === 'offline')
      ? [{ id: -1, text: view.status === 'offline' ? 'Offline · rejoin from the menu' : 'Reconnecting…', error: true }]
      : [];

  return (
    <>
      {screen}
      <TopLayer items={[...toasts, ...notice]} />
      {net && session && view.status === 'offline' ? (
        <button type="button" className="rejoin" onClick={() => void net.joinRoom(session.code, me?.name ?? name).catch(() => net.leaveRoom())}>
          REJOIN
        </button>
      ) : null}
    </>
  );
}

/** Practice sizes its board from the screen, so it waits for native detection (instant on the web). */
function PracticeApp({ gameId }: { gameId: string }) {
  const detected = useNativePxPerMm();
  const params = useMemo(() => new URL(window.location.href).searchParams, []);
  if (detected === undefined) return null;
  const Practice = gameFor(GAMES, gameId).screens?.Practice;
  if (!Practice) return null;
  return <Practice pxPerMm={effectivePxPerMm(readStoredPxPerMm(storage()), detected)} params={params} onExit={() => window.location.assign('/')} />;
}
