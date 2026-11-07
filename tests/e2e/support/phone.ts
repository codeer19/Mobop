import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const BASE = 'http://127.0.0.1:3917';
/** Second server: 6 s seat hold, first to 3 points (playwright.config.ts). */
export const BASE_SHORT = 'http://127.0.0.1:3918';
export const QA_DATE = '2026-11-07';
export const QA_DIR = fileURLToPath(new URL(`../../../docs/qa/${QA_DATE}/regression-1/`, import.meta.url));
mkdirSync(QA_DIR, { recursive: true });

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
export interface Frame {
  tick: number;
  ball: { x: number; y: number; vx: number; vy: number };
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
export interface StoredSession {
  code: string;
  playerId: string;
  seatToken: string;
  name: string;
}

type HookWindow = { __mobop?: { frame(): Frame | null; court(): Court | null; flickAtBall(vx: number, vy: number): void } };

export interface PhoneOpts {
  dpr?: number;
  /** 'short' = the server with HOLD_MS=6000 and POINTS_TO_WIN=3. Default: production rules. */
  server?: 'prod' | 'short';
}

/** One simulated phone: a browser context (390x844 @2x, touch, mobile) plus the traffic it has seen. */
export class Phone {
  court: Court | null = null;
  readonly events: WsEvent[] = [];
  readonly pageErrors: string[] = [];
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
    const phone = new Phone(NAMES[index - 1] ?? `P${index}`, index, ctx, opts.server === 'short' ? BASE_SHORT : BASE);
    phone.page = await ctx.newPage();
    phone.attach(phone.page);
    return phone;
  }

  /** Wire traffic sniffing and error capture to a page (also used for the page reopened after a disconnect). */
  attach(page: Page): void {
    this.page = page;
    page.on('pageerror', (e) => this.pageErrors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') this.consoleErrors.push(m.text());
    });
    page.on('websocket', (ws) => {
      ws.on('framereceived', (f) => {
        const s = typeof f.payload === 'string' ? f.payload : '';
        if (!s.startsWith('42[')) return;
        let arr: unknown;
        try {
          arr = JSON.parse(s.slice(2));
        } catch {
          return;
        }
        if (!Array.isArray(arr) || typeof arr[0] !== 'string') return;
        const event = arr[0];
        const payload: unknown = arr[1];
        if (event === 'game:layout') this.court = (payload as { court: Court }).court;
        if (event === 'game:snap') return; // 30 Hz, not stored
        this.events.push({ t: Date.now(), event, payload });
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

  async goto(p = '/'): Promise<void> {
    await this.page.goto(this.base + p);
  }

  tid(id: string) {
    return this.page.getByTestId(id);
  }

  // ---------- joining ----------

  /** Menu -> PLAY -> CREATE ROOM -> name -> lobby. Returns the room code. */
  async createRoom(): Promise<string> {
    await this.goto('/');
    await this.tid('btn-play').click();
    await this.tid('btn-create').click();
    await this.tid('name-input').fill(this.label);
    await this.tid('btn-name-ok').click();
    await this.tid('screen-lobby').waitFor();
    return this.lobbyCode();
  }

  async lobbyCode(): Promise<string> {
    return (await this.tid('code-tiles').innerText()).replace(/\s+/g, '');
  }

  /** Menu -> PLAY -> type the code -> JOIN ROOM -> name. Does not wait for the lobby. */
  async startJoinByTyping(code: string): Promise<void> {
    await this.goto('/');
    await this.tid('btn-play').click();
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

  async joinByTyping(code: string): Promise<void> {
    await this.startJoinByTyping(code);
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

  async flickAtBall(vx: number, vy: number): Promise<void> {
    await this.page.evaluate(([x, y]) => (window as unknown as HookWindow).__mobop?.flickAtBall(x as number, y as number), [vx, vy]);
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
  const code = await host.createRoom();
  for (const p of phones.slice(1)) {
    if (p.index === 2) await p.joinByTyping(code);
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
  for (const p of phones) expect(p.pageErrors, `${p.label} page errors`).toEqual([]);
}
