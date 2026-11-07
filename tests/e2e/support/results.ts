import type { Phone } from './phone.js';

type ResultsWindow = { __results?: string[] };

/**
 * Installs a MutationObserver that logs the score pair shown on the results screen every time it changes.
 * An entry is "a-b" while a results screen is mounted and "-" while none is. It catches a wrong score that is
 * corrected a moment later (QA-2), which a single read after the screen settled would miss.
 */
export async function watchResults(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as ResultsWindow;
    const log: string[] = [];
    w.__results = log;
    const read = (): void => {
      const el = document.querySelector('[data-testid^="screen-results"]') as HTMLElement | null;
      let entry = '-';
      if (el) {
        const nums = el.innerText.split('\n').map((l) => l.trim()).filter((l) => /^\d+$/.test(l));
        entry = nums.length >= 2 ? `${nums[0]}-${nums[1]}` : `?(${nums.join(',')})`;
      }
      if (log[log.length - 1] !== entry) log.push(entry);
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
    read();
  });
}

/** Score pairs observed while a results screen was mounted, one array per appearance of the screen. */
export async function resultsAppearances(phone: Phone): Promise<string[][]> {
  const log = await phone.page.evaluate(() => (window as unknown as ResultsWindow).__results ?? []);
  const out: string[][] = [];
  let cur: string[] | null = null;
  for (const e of log) {
    if (e === '-') {
      cur = null;
      continue;
    }
    if (!cur) {
      cur = [];
      out.push(cur);
    }
    cur.push(e);
  }
  return out;
}

/** The score of the newest matchEnd event this phone received from the server, as "coral-cyan", or null. */
export function serverFinalScore(phone: Phone): { score: string; winner: number } | null {
  const ev = phone
    .simEvents()
    .filter((e) => e.ev.type === 'matchEnd')
    .at(-1)?.ev as { score?: [number, number]; winner?: number } | undefined;
  if (!ev?.score || ev.winner === undefined) return null;
  return { score: `${ev.score[0]}-${ev.score[1]}`, winner: ev.winner };
}
