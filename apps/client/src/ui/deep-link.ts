import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@mobop/protocol';

/** Upper-cases and keeps only room-code letters (A–Z without I, L, O), max 4. */
export function sanitizeCode(raw: string): string {
  let out = '';
  for (const ch of raw.toUpperCase()) {
    if (ROOM_CODE_ALPHABET.includes(ch)) out += ch;
    if (out.length === ROOM_CODE_LENGTH) break;
  }
  return out;
}

/** Room code from `?join=CODE` or a `/j/CODE` path, or null. */
export function parseJoinCode(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, 'https://mobop.app');
  } catch {
    return null;
  }
  const q = url.searchParams.get('join');
  const m = /\/j\/([A-Za-z]{4})\/?$/.exec(url.pathname);
  const raw = q ?? m?.[1] ?? null;
  if (!raw) return null;
  const code = sanitizeCode(raw);
  return code.length === ROOM_CODE_LENGTH && raw.length === ROOM_CODE_LENGTH ? code : null;
}

export interface PracticeOptions {
  practice: boolean;
  /** `?practice=1` = Slime Volley, `?practice=chase` = Ghost Chase, `?practice=bash` = Bumper Bash. */
  game?: 'slime-volley' | 'ghost-chase' | 'bumper-bash';
  /** Bumper Bash practice bots (`&bots=N`, 1..3). */
  bots?: number;
  /** Points to win (`&to=N`, 1..11). */
  pointsToWin?: number;
  /** `&bot=0` turns the practice bot off (the ball simply lands on the cyan floor). */
  bot?: boolean;
}

/** `?practice=1[&to=N]` or `?practice=chase` (not linked from the menu; for development and e2e). */
export function parsePractice(href: string): PracticeOptions {
  let url: URL;
  try {
    url = new URL(href, 'https://mobop.app');
  } catch {
    return { practice: false };
  }
  const p = url.searchParams.get('practice');
  if (p === 'chase') return { practice: true, game: 'ghost-chase' };
  if (p === 'bash') {
    const bots = Number.parseInt(url.searchParams.get('bots') ?? '', 10);
    return Number.isInteger(bots) && bots >= 1 && bots <= 3 ? { practice: true, game: 'bumper-bash', bots } : { practice: true, game: 'bumper-bash' };
  }
  if (p !== '1') return { practice: false };
  const to = Number.parseInt(url.searchParams.get('to') ?? '', 10);
  // `game` omitted = Slime Volley (keeps the v1 shape of this object)
  const out: PracticeOptions = { practice: true };
  if (Number.isInteger(to) && to >= 1 && to <= 11) out.pointsToWin = to;
  if (url.searchParams.get('bot') === '0') out.bot = false;
  return out;
}
