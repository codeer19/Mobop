import { fileURLToPath } from 'node:url';
import type { Phone } from './phone.js';
import { writeFileSync } from 'node:fs';
import type { CaptureResult, ChaseBotOpts, ChaseBotStats, RecSample } from './chase-brain.js';

export type { ChaseBotOpts, ChaseBotStats, RecSample } from './chase-brain.js';

const ENTRY = fileURLToPath(new URL('./chase-brain.ts', import.meta.url));

let bundle: Promise<string> | null = null;

/** chase-brain.ts + the real @mobop/chase-sim as one browser script that defines `chaseQa` (esbuild, in memory, once). */
function brainSource(): Promise<string> {
  bundle ??= import('esbuild').then(async (esbuild) => {
    const r = await esbuild.build({
      entryPoints: [ENTRY],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'chaseQa',
      platform: 'browser',
      target: 'es2022',
      logLevel: 'silent',
    });
    const out = r.outputFiles[0];
    if (!out) throw new Error('chase-bot: esbuild produced no output');
    return out.text;
  });
  return bundle;
}

type QaApi = {
  startBot(o: Partial<ChaseBotOpts>): void;
  setBot(o: Partial<ChaseBotOpts>): void;
  botStats(): ChaseBotStats | null;
  stopBot(): void;
  startRecorder(): void;
  stopRecorder(): RecSample[];
  drainRecorder(): RecSample[];
  captureWhen(kind: 'jump' | 'slide', timeoutMs: number): Promise<CaptureResult | null>;
  cancelCapture(): void;
};
type QaWin = { chaseQa?: QaApi };

/** Defines window.chaseQa on the phone's current document (idempotent; lost on a page reload). */
export async function installChaseTools(phone: Phone): Promise<void> {
  const has = await phone.page.evaluate(() => (window as unknown as QaWin).chaseQa !== undefined);
  if (has) return;
  await phone.page.addScriptTag({ content: await brainSource() });
}

/**
 * Starts the scripted ghost player on this phone. It acts only while the phone is the active one (frame.activeSlot is this
 * phone's slot), so it can run on every phone of a room at once. Options: see ChaseBotOpts in chase-brain.ts.
 */
export async function startChaseBot(phone: Phone, opts: Partial<ChaseBotOpts> = {}): Promise<void> {
  await installChaseTools(phone);
  await phone.page.evaluate((o) => (window as unknown as QaWin).chaseQa!.startBot(o), { seed: phone.index * 7919, ...opts });
}

export async function setChaseBot(phone: Phone, patch: Partial<ChaseBotOpts>): Promise<void> {
  await phone.page.evaluate((p) => (window as unknown as QaWin).chaseQa?.setBot(p), patch);
}

export async function chaseBotStats(phone: Phone): Promise<ChaseBotStats | null> {
  return phone.page.evaluate(() => (window as unknown as QaWin).chaseQa?.botStats() ?? null);
}

export async function stopChaseBot(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => (window as unknown as QaWin).chaseQa?.stopBot()).catch(() => undefined);
}

/** Records one sample per animation frame (drawn frame, drawn ghost, HUD flags) until stopChaseRecorder. */
export async function startChaseRecorder(phone: Phone): Promise<void> {
  await installChaseTools(phone);
  await phone.page.evaluate(() => (window as unknown as QaWin).chaseQa!.startRecorder());
}

export async function stopChaseRecorder(phone: Phone): Promise<RecSample[]> {
  return phone.page.evaluate(() => (window as unknown as QaWin).chaseQa?.stopRecorder() ?? []);
}

/**
 * Waits on every phone for the ghost to be mid-jump / mid-slide on screen and saves the canvas snapshot of the first phone that
 * gets there to ile. Returns what was captured, or null on timeout.
 */
export async function captureMid(phones: readonly Phone[], kind: 'jump' | 'slide', file: string, timeoutMs = 30_000): Promise<(CaptureResult & { phone: number }) | null> {
  await Promise.all(phones.map((p) => installChaseTools(p)));
  const runs = phones.map((p) => p.page.evaluate(([k, t]) => (window as unknown as QaWin).chaseQa!.captureWhen(k as 'jump' | 'slide', t as number), [kind, timeoutMs] as const).catch(() => null));
  const winner = await new Promise<(CaptureResult & { phone: number }) | null>((resolve) => {
    let pending = runs.length;
    runs.forEach((r, i) =>
      void r.then((v) => {
        if (v) resolve({ ...v, phone: phones[i]!.index });
        else if (--pending === 0) resolve(null);
      }),
    );
  });
  await Promise.all(phones.map((p) => p.page.evaluate(() => (window as unknown as QaWin).chaseQa?.cancelCapture()).catch(() => undefined)));
  if (winner) writeFileSync(file, Buffer.from(winner.dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  return winner;
}
