import { expect, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { WS_PROBE_SCRIPT } from './probe.js';
import { lagScript } from './lag.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const BASE = 'http://127.0.0.1:3917';
/** Second server: 6 s seat hold, first to 3 points (playwright.config.ts). */
export const BASE_SHORT = 'http://127.0.0.1:3918';
/** Server with POINTS_TO_WIN=99 (long input measurements). */
export const BASE_LONG = 'http://127.0.0.1:3919';
/** Server with BASH_SECONDS=15 (Bumper Bash timer, overtime and short-match specs). */
export const BASE_BASH_SHORT = 'http://127.0.0.1:3920';
export const QA_DATE = '2026-11-07';
export const QA_DIR = fileURLToPath(new URL('../../../docs/qa/2026-11-07-v2/', import.meta.url));
mkdirSync(QA_DIR, { recursive: true });
/** Screenshots, measurements and raw traces of the Ghost Chase / arcade review. */
export const QA_CHASE_DIR = fileURLToPath(new URL('../../../docs/qa/2026-11-07-ghost-chase/', import.meta.url));
mkdirSync(QA_CHASE_DIR, { recursive: true });
/** Screenshots, measurements and raw traces of the Bumper Bash review. */
export const QA_BASH_DIR = fileURLToPath(new URL('../../../docs/qa/2026-11-07-bumper-bash/', import.meta.url));
mkdirSync(QA_BASH_DIR, { recursive: true });

export type GameKey = 'slime-volley' | 'ghost-chase' | 'bumper-bash';
/** The PLAY button of each game card on the arcade home screen. */
export const PLAY_BUTTON: Record<GameKey, string> = { 'slime-volley': 'btn-play', 'ghost-chase': 'btn-play-ghost-chase', 'bumper-bash': 'btn-play-bumper-bash' };

export const PHONE_VIEWPORT = { width: 390, height: 844 } as const;
export const NAMES = ['Mia', 'Leo', 'Zoe', 'Kai'] as const;

export type Team = 0 | 1;

export interface CourtRect {
  playerId: string;
  team: Team;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Court {
  rects: CourtRect[];
  width: number;
  height: number;
  floorY: number;
  netX: number;
  netHalfWidth: number;
  netTopY: number;
  gapMm: number;
}
/** A slime as rendered (interpolated) by the page. */
export interface FramePlayer {
  id: string;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  facing: -1 | 1;
  swinging: boolean;
}
export interface Frame {
  tick: number;
  ball: { x: number; y: number; vx: number; vy: number };
  ballAngle: number;
  /** One slime per phone, in court.rects order. */
  players: FramePlayer[];
  phase: 'countdown' | 'rally' | 'point' | 'matchEnd';
  phaseTicks: number;
  paused: boolean;
  score: [number, number];
  serving: Team;
  touches: { team: Team | null; count: number };
  clockTicks: number;
  goldenPoint: boolean;
  winner: Team | null;
  mood: string;
}
export interface SimEventLike {
  type: string;
  [k: string]: unknown;
}
export interface WsEvent {
  /** Node-side Date.now() when the frame was received by the test process. */
  t: number;
  event: string;
  payload: unknown;
}
/** The Ghost Chase track as sent in chase:layout (the fields the specs read). */
export interface ChaseTrackLike {
  rects: { playerId: string; x: number; y: number; w: number; h: number }[];
  length: number;
  height: number;
  floorY: number;
  gapMm: number;
}
/** A chase:events entry: every field of the chase-sim ChaseEvent union, optional. */
export interface ChaseEventLike {
  type: string;
  x?: number;
  from?: number;
  to?: number;
  slot?: number;
  obstacleId?: number;
  kind?: string;
  distance?: number;
  secondsLeft?: number;
}
/** The Bumper Bash arena as sent in bash:layout. */
export interface BashArenaLike {
  rects: { playerId: string; x: number; y: number; w: number; h: number }[];
  width: number;
  height: number;
  gapMm: number;
  line: { x0: number; y0: number; x1: number; y1: number; r: number };
}
/** A bash:events entry: every field of the bash-sim BashEvent union, optional. */
export interface BashEventLike {
  type: string;
  playerId?: string;
  by?: string | null;
  a?: string;
  b?: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  impulse?: number;
  livesLeft?: number;
  place?: number;
  secondsLeft?: number;
  players?: string[];
  winner?: string | null;
  ranking?: string[];
}
export interface StoredSession {
  code: string;
  playerId: string;
  seatToken: string;
  name: string;
}

type HookWindow = { __mobop?: { frame(): Frame | null; court(): Court | null; swipe(vx: number, vy: number): void; localPlayer(): FramePlayer | null } };

/** One row of room:state.players (the fields the specs read). */
export interface RoomPlayerLike {
  id: string;
  name: string;
  team: Team;
  slot: number;
  ready: boolean;
  connected: boolean;
  avatar: string;
}
export interface RoomStateLike {
  code: string;
  phase: string;
  hostId: string;
  players: RoomPlayerLike[];
}

export interface PhoneOpts {
  dpr?: number;
  /** 'short' = the server with HOLD_MS=6000 and POINTS_TO_WIN=3. Default: production rules (first to 5). */
  server?: 'prod' | 'short' | 'long' | 'bash-short';
  /** Install the websocket timing probe (support/probe.ts) before the page loads. */
  probe?: boolean;
  /** Which game's card the helpers click: createRoom, startJoinByTyping, assemble, reachGame. Default Slime Volley. */
  game?: GameKey;
  /** Artificial one-way delay (ms) on every websocket message in both directions (support/lag.ts). RTT = 2x. */
  lagMs?: number;
}

/** One simulated phone: a browser context (390x844 @2x, touch, mobile) plus the traffic it has seen. */
export class Phone {
  court: Court | null = null;
  readonly events: WsEvent[] = [];
  /** Client -> server events (input:flick, ...) with the time the test process saw them leave. */
  readonly sent: WsEvent[] = [];
  /** game:snap payloads, stored only while `recordSnaps` is true (30 Hz would otherwise fill memory). */
  readonly snaps: WsEvent[] = [];
  recordSnaps = false;
  /** Ghost Chase: the track from the last chase:layout, and chase:snap payloads (stored only while `recordSnaps`). */
  track: ChaseTrackLike | null = null;
  readonly chaseSnaps: WsEvent[] = [];
  /** Bumper Bash: the arena from the last bash:layout, and bash:snap payloads (stored only while 
ecordSnaps). */
  arena: BashArenaLike | null = null;
  readonly bashSnaps: WsEvent[] = [];
  private cdpSession: CDPSession | null = null;
  readonly pageErrors: string[] = [];
  /** The same errors with the time they happened and the stack (for the bug reports). */
  readonly pageErrorDetails: { t: number; message: string; stack: string }[] = [];
  readonly consoleErrors: string[] = [];
  page!: Page;
  /** Animation frames per second measured during the last trace. */
  renderFps = 0;

  private constructor(
    readonly label: string,
    /** 1-based join order. */
    readonly index: number,
    readonly ctx: BrowserContext,
    readonly base: string,
  ) {}

  static async create(browser: Browser, index: number, opts: PhoneOpts & { width?: number; height?: number } = {}): Promise<Phone> {
    const ctx = await browser.newContext({
      viewport: { width: opts.width ?? PHONE_VIEWPORT.width, height: opts.height ?? PHONE_VIEWPORT.height },
      deviceScaleFactor: opts.dpr ?? 2,
      isMobile: true,
      hasTouch: true,
    });
    if (opts.probe) await ctx.addInitScript(WS_PROBE_SCRIPT);
    if (opts.lagMs) await ctx.addInitScript(lagScript(opts.lagMs));
    const phone = new Phone(NAMES[index - 1] ?? `P${index}`, index, ctx, opts.server === 'short' ? BASE_SHORT : opts.server === 'long' ? BASE_LONG : opts.server === 'bash-short' ? BASE_BASH_SHORT : BASE);
    phone.page = await ctx.newPage();
    phone.attach(phone.page);
    return phone;
  }

  /** Wire traffic sniffing and error capture to a page (also used for the page reopened after a disconnect). */
  attach(page: Page): void {
    this.page = page;
    this.cdpSession = null;
    page.on('pageerror', (e) => {
      this.pageErrors.push(e.message);
      this.pageErrorDetails.push({ t: Date.now(), message: e.message, stack: e.stack ?? '' });
    });
    page.on('console', (m) => {
      if (m.type() === 'error') this.consoleErrors.push(m.text());
    });
    page.on('websocket', (ws) => {
      const parse = (payload: unknown): { event: string; payload: unknown } | null => {
        const s = typeof payload === 'string' ? payload : '';
        if (!s.startsWith('42')) return null;
        const open = s.indexOf('[');
        if (open < 0 || open > 6) return null;
        let arr: unknown;
        try {
          arr = JSON.parse(s.slice(open));
        } catch {
          return null;
        }
        if (!Array.isArray(arr) || typeof arr[0] !== 'string') return null;
        return { event: arr[0], payload: arr[1] };
      };
      ws.on('framereceived', (f) => {
        const m = parse(f.payload);
        if (!m) return;
        if (m.event === 'game:layout') this.court = (m.payload as { court: Court }).court;
        if (m.event === 'chase:layout') this.track = (m.payload as { track: ChaseTrackLike }).track;
        if (m.event === 'bash:layout') this.arena = (m.payload as { arena: BashArenaLike }).arena;
        if (m.event === 'bash:snap') {
          if (this.recordSnaps) this.bashSnaps.push({ t: Date.now(), event: m.event, payload: m.payload });
          return; // 30 Hz, not stored otherwise
        }
        if (m.event === 'game:snap') {
          if (this.recordSnaps) this.snaps.push({ t: Date.now(), event: m.event, payload: m.payload });
          return; // 30 Hz, not stored otherwise
        }
        if (m.event === 'chase:snap') {
          if (this.recordSnaps) this.chaseSnaps.push({ t: Date.now(), event: m.event, payload: m.payload });
          return; // 30 Hz, not stored otherwise
        }
        this.events.push({ t: Date.now(), event: m.event, payload: m.payload });
      });
      ws.on('framesent', (f) => {
        const m = parse(f.payload);
        if (m) this.sent.push({ t: Date.now(), event: m.event, payload: m.payload });
      });
    });
  }

  eventsOf(event: string): WsEvent[] {
    return this.events.filter((e) => e.event === event);
  }

  /** All sim events (game:events payloads flattened) with their arrival time. */
  simEvents(): { t: number; tick: number; ev: SimEventLike }[] {
    return this.eventsOf('game:events').flatMap((e) => {
      const p = e.payload as { tick: number; events: SimEventLike[] };
      return p.events.map((ev) => ({ t: e.t, tick: p.tick, ev }));
    });
  }

  /** All Bumper Bash events (bash:events payloads flattened) with the arrival time (test process clock). */
  bashEvents(): { t: number; tick: number; ev: BashEventLike }[] {
    return this.eventsOf('bash:events').flatMap((e) => {
      const p = e.payload as { tick: number; events: BashEventLike[] };
      return p.events.map((ev) => ({ t: e.t, tick: p.tick, ev }));
    });
  }

  /** All Ghost Chase events (chase:events payloads flattened) with the arrival time (test process clock). */
  chaseEvents(): { t: number; tick: number; ev: ChaseEventLike }[] {
    return this.eventsOf('chase:events').flatMap((e) => {
      const p = e.payload as { tick: number; events: ChaseEventLike[] };
      return p.events.map((ev) => ({ t: e.t, tick: p.tick, ev }));
    });
  }

  async goto(p = '/'): Promise<void> {
    await this.page.goto(this.base + p);
  }

  /** Screenshot into docs/qa/2026-11-07-ghost-chase/<name>.png (no phone suffix: the caller names it). */
  async shotChase(name: string): Promise<string> {
    const file = path.join(QA_CHASE_DIR, `${name}.png`);
    await this.page.evaluate(() => document.fonts.ready);
    await this.page.screenshot({ path: file });
    return file;
  }

  /** Screenshot into docs/qa/2026-11-07-bumper-bash/<name>.png. */
  async shotBash(name: string): Promise<string> {
    const file = path.join(QA_BASH_DIR, `${name}.png`);
    await this.page.evaluate(() => document.fonts.ready);
    await this.page.screenshot({ path: file });
    return file;
  }

  tid(id: string) {
    return this.page.getByTestId(id);
  }

  // ---------- joining ----------

  /** Arcade home -> the game's card PLAY -> CREATE ROOM -> name -> lobby. Returns the room code. */
  async createRoom(game: GameKey = 'slime-volley'): Promise<string> {
    await this.goto('/');
    await this.tid(PLAY_BUTTON[game]).click();
    await this.tid('btn-create').click();
    // the name sheet is skipped when this browser already stored a name (a second room in the same context)
    await Promise.race([this.tid('name-input').waitFor(), this.tid('screen-lobby').waitFor()]);
    await this.nameIfAsked();
    await this.tid('screen-lobby').waitFor();
    return this.lobbyCode();
  }

  async lobbyCode(): Promise<string> {
    return (await this.tid('code-tiles').innerText()).replace(/\s+/g, '');
  }

  /** Menu -> PLAY -> type the code -> JOIN ROOM -> name. Does not wait for the lobby. */
  async startJoinByTyping(code: string, game: GameKey = 'slime-volley'): Promise<void> {
    await this.goto('/');
    await this.tid(PLAY_BUTTON[game]).click();
    await this.tid('code-input').fill(code);
    await this.tid('btn-join').click();
    await this.nameIfAsked();
  }

  /** Deep link `/?join=CODE` (what the QR code carries) -> JOIN ROOM -> name. Does not wait for the lobby. */
  async startJoinByLink(code: string): Promise<void> {
    await this.goto(`/?join=${code}`);
    await this.tid('btn-join').click();
    await this.nameIfAsked();
  }

  private async nameIfAsked(): Promise<void> {
    const name = this.tid('name-input');
    if (await name.isVisible().catch(() => false)) {
      await name.fill(this.label);
      await this.tid('btn-name-ok').click();
    }
  }

  async joinByTyping(code: string, game: GameKey = 'slime-volley'): Promise<void> {
    await this.startJoinByTyping(code, game);
    await this.tid('screen-lobby').waitFor();
  }

  async joinByLink(code: string): Promise<void> {
    await this.startJoinByLink(code);
    await this.tid('screen-lobby').waitFor();
  }

  // ---------- state probes ----------

  async frame(): Promise<Frame | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__mobop?.frame() ?? null);
  }

  /** The frame plus the page's own epoch-ms clock at the moment it was read (all phones share one machine clock). */
  async stampedFrame(): Promise<{ f: Frame | null; wall: number }> {
    return this.page.evaluate(() => ({ f: (window as unknown as HookWindow).__mobop?.frame() ?? null, wall: Date.now() }));
  }

  /** The board layout as the page itself holds it (debug hook court()). */
  async hookCourt(): Promise<Court | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__mobop?.court() ?? null);
  }

  /** Debug-hook swipe (world mm/s, +y down): same path as a real touch, minus the finger. */
  async swipe(vx: number, vy: number): Promise<void> {
    await this.page.evaluate(([x, y]) => (window as unknown as HookWindow).__mobop?.swipe(x as number, y as number), [vx, vy]);
  }

  /** This phone's own slime as the page renders it (server state, interpolated). */
  async localPlayer(): Promise<FramePlayer | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__mobop?.localPlayer() ?? null);
  }

  /** CDP session for real touch events (one per page; re-created after a page swap). */
  async cdp(): Promise<CDPSession> {
    if (!this.cdpSession) this.cdpSession = await this.ctx.newCDPSession(this.page);
    return this.cdpSession;
  }

  /** The newest room:state this phone received, or null. */
  roomState(): RoomStateLike | null {
    const e = this.eventsOf('room:state').at(-1);
    return e ? (e.payload as RoomStateLike) : null;
  }

  async session(): Promise<StoredSession | null> {
    const raw = await this.page.evaluate(() => localStorage.getItem('mobop.session'));
    if (!raw) return null;
    const all = Object.values(JSON.parse(raw) as Record<string, StoredSession>);
    return all.at(-1) ?? null;
  }

  async playerId(): Promise<string> {
    const s = await this.session();
    if (!s) throw new Error(`${this.label}: no stored session`);
    return s.playerId;
  }

  /** Text of the two HUD score pills: [coral, cyan]. */
  async hudScore(): Promise<[string, string]> {
    const a = await this.tid('score-coral').innerText();
    const b = await this.tid('score-cyan').innerText();
    return [a.split('\n')[0]!.trim(), b.split('\n')[0]!.trim()];
  }

  async shot(scenario: string): Promise<string> {
    const file = path.join(QA_DIR, `${scenario}-phone${this.index}.png`);
    await this.page.evaluate(() => document.fonts.ready);
    await this.page.screenshot({ path: file });
    return file;
  }

  async close(): Promise<void> {
    await this.ctx.close().catch(() => undefined);
  }
}

export async function newPhones(browser: Browser, n: number, opts: PhoneOpts = {}): Promise<Phone[]> {
  const out: Phone[] = [];
  for (let i = 1; i <= n; i++) out.push(await Phone.create(browser, i, opts));
  return out;
}

export async function closeAll(phones: readonly Phone[]): Promise<void> {
  await Promise.all(phones.map((p) => p.close()));
}

/** Phone 1 creates; phone 2 joins by typing the code; the rest join through the deep link. */
export async function assemble(browser: Browser, n: number, opts: PhoneOpts = {}): Promise<{ phones: Phone[]; code: string }> {
  const phones = await newPhones(browser, n, opts);
  const host = phones[0]!;
  const game = opts.game ?? 'slime-volley';
  const code = await host.createRoom(game);
  for (const p of phones.slice(1)) {
    if (p.index === 2) await p.joinByTyping(code, game);
    else await p.joinByLink(code);
  }
  await expect(host.tid('lobby-count')).toHaveText(new RegExp(`^${n} / 4`));
  return { phones, code };
}

/** Everyone taps READY (host last), then the host taps START GAME. Resolves when every phone shows the arrange screen. */
export async function readyAndStart(phones: readonly Phone[]): Promise<void> {
  const [host, ...guests] = phones as [Phone, ...Phone[]];
  for (const g of guests) await g.tid('btn-ready').click();
  await host.tid('btn-ready').click();
  await expect(host.tid('btn-start')).toBeEnabled();
  await host.tid('btn-start').click();
  for (const p of phones) await p.tid('screen-arrange').waitFor();
}

/** Everyone taps I'M IN PLACE. Resolves when every phone shows the game screen. */
export async function placeAll(phones: readonly Phone[]): Promise<void> {
  for (const p of phones) await p.tid('btn-placed').click();
  for (const p of phones) await p.tid('screen-game').waitFor();
}

/** Full path from nothing to a running match on n phones. */
export async function reachGame(browser: Browser, n: number, opts: PhoneOpts = {}): Promise<{ phones: Phone[]; code: string }> {
  const r = await assemble(browser, n, opts);
  await readyAndStart(r.phones);
  await placeAll(r.phones);
  return r;
}

/** Waits (polling the page) until the predicate holds for the phone's current frame. */
export async function waitFrame(phone: Phone, pred: (f: Frame) => boolean, timeout = 20_000): Promise<Frame> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const f = await phone.frame();
    if (f && pred(f)) return f;
    if (Date.now() > deadline) throw new Error(`${phone.label}: waitFrame timed out; last frame ${JSON.stringify(f)}`);
    await sleep(25);
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ---------- measurements ----------

const MEASURE_FILE = path.join(QA_DIR, 'measurements.json');

/** Merge a measurement into docs/qa/<date>/measurements.json (specs run serially). */
export function record(key: string, value: unknown): void {
  let all: Record<string, unknown> = {};
  if (existsSync(MEASURE_FILE)) {
    try {
      all = JSON.parse(readFileSync(MEASURE_FILE, 'utf8')) as Record<string, unknown>;
    } catch {
      all = {};
    }
  }
  all[key] = value;
  writeFileSync(MEASURE_FILE, JSON.stringify(all, null, 2));
}

/** Appends one JSON line to docs/qa/<date>/regression-1/samples.jsonl (raw samples from every run, unlike record() which keeps the last). */
export function appendSample(key: string, value: unknown): void {
  appendFileSync(path.join(QA_DIR, 'samples.jsonl'), JSON.stringify({ key, at: new Date().toISOString(), value }) + '\n');
}

/** Fails the test if any phone logged an uncaught page error. */
export function expectNoPageErrors(phones: readonly Phone[]): void {
  for (const p of phones) {
    // the stack and the time go into the log, so a page error can be reported with evidence
    if (p.pageErrorDetails.length) {
      const d = p.pageErrorDetails.map((e) => ({ ...e, stack: e.stack.split('\n').slice(0, 8).join(' | ') }));
      console.log(`PAGE ERROR on ${p.label}: ${JSON.stringify(d)}`);
    }
    expect(p.pageErrors, `${p.label} page errors`).toEqual([]);
  }
}

/**
 * Page errors that are already filed as product bugs (docs/qa/2026-11-07-ghost-chase-report.md). Specs that are about something else
 * use expectNoNewPageErrors so one known bug does not hide their own result; the bug itself has its own test (17, F-3).
 *  F-3: Phaser WebGL 'Framebuffer status: Incomplete Attachment' thrown from the ScaleManager resize when the Ghost Chase game
 *       screen is replaced by the game over screen.
 */
export const KNOWN_PAGE_ERRORS: readonly RegExp[] = [/^Framebuffer status: Incomplete Attachment$/];

/** Like expectNoPageErrors, but errors matching KNOWN_PAGE_ERRORS are counted (record 'known.pageErrors') instead of failing. */
export function expectNoNewPageErrors(phones: readonly Phone[]): void {
  let known = 0;
  for (const p of phones) {
    const fresh = p.pageErrorDetails.filter((e) => !KNOWN_PAGE_ERRORS.some((re) => re.test(e.message)));
    known += p.pageErrorDetails.length - fresh.length;
    if (fresh.length) console.log('PAGE ERROR on ' + p.label + ': ' + JSON.stringify(fresh.map((e) => ({ ...e, stack: e.stack.split('\n').slice(0, 8).join(' | ') }))));
    expect(fresh.map((e) => e.message), p.label + ' page errors (known F-3 excluded)').toEqual([]);
  }
  if (known) record('known.pageErrors.F-3.lastTest', known);
}
