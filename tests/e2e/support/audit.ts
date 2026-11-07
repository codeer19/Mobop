import type { Page } from '@playwright/test';

/** Palette tokens from .kiro/steering/visual-design.md (lower-case hex). */
export const PALETTE: Record<string, string> = {
  ink: '#2a1745',
  'lime-100': '#eefcc8', 'lime-300': '#d2f77e', 'lime-500': '#a5e040', 'lime-700': '#6cb52f', 'lime-900': '#3d8526',
  'grape-300': '#a98bff', 'grape-500': '#7a4df0', 'grape-700': '#5230b8', 'grape-900': '#321c78',
  'coral-300': '#ffa392', 'coral-500': '#ff6b57', 'coral-700': '#d6433a',
  'cyan-300': '#8be7ff', 'cyan-500': '#27c0ee', 'cyan-700': '#1687b8',
  'sunny-300': '#ffe38a', 'sunny-500': '#ffc531', 'sunny-700': '#e09a12',
  'cream-50': '#fff9ee', 'cream-100': '#fff1da', 'cream-300': '#f2ddba',
  'sand-500': '#e3bf86', 'sand-700': '#b98e55',
  'lilac-100': '#e9e1ff', 'lilac-300': '#cdbdff',
};

export interface AuditButton {
  label: string;
  testId: string | null;
  w: number;
  h: number;
  top: number;
  bottom: number;
}
export interface AuditText {
  text: string;
  px: number;
  family: string;
  top: number;
  bottom: number;
}
export interface AuditResult {
  viewport: { w: number; h: number };
  buttons: AuditButton[];
  texts: AuditText[];
  offPalette: { el: string; prop: string; value: string }[];
}

/** Measures the visible DOM of a 390x844 page: buttons, text and colours. Phaser canvas pixels are not covered. */
export async function auditPage(page: Page): Promise<AuditResult> {
  const palette = Object.values(PALETTE);
  return page.evaluate((pal) => {
    const known = new Set(pal);
    const hex = (r: number, g: number, b: number): string => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    const parse = (c: string): { hex: string; a: number } | null => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      if (p.length < 3) return null;
      return { hex: hex(Math.round(p[0]!), Math.round(p[1]!), Math.round(p[2]!)), a: p[3] ?? 1 };
    };
    const visible = (el: Element): DOMRect | null => {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const name = (el: Element): string => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}`;
    const buttons: AuditButton[] = [];
    const texts: AuditText[] = [];
    const off: { el: string; prop: string; value: string }[] = [];
    for (const el of Array.from(document.querySelectorAll('*'))) {
      if (el.closest('canvas')) continue;
      const r = visible(el);
      if (!r) continue;
      const cs = getComputedStyle(el);
      if (el.tagName === 'BUTTON') {
        buttons.push({
          label: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30),
          testId: el.getAttribute('data-testid'),
          w: r.width,
          h: r.height,
          top: r.top,
          bottom: r.bottom,
        });
      }
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (own.length > 0) {
        texts.push({
          text: own.map((n) => n.textContent!.trim()).join(' ').slice(0, 40),
          px: Number.parseFloat(cs.fontSize),
          family: cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim(),
          top: r.top,
          bottom: r.bottom,
        });
      }
      const props: [string, string][] = [['color', cs.color]];
      if (own.length === 0) props.length = 0;
      props.push(['background-color', cs.backgroundColor]);
      if (Number.parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') props.push(['border-color', cs.borderTopColor]);
      // Only painted shapes: an <svg> root or <image> carries the default black fill but paints nothing itself.
      if (el instanceof SVGElement && ['path', 'circle', 'rect', 'ellipse', 'polygon', 'polyline', 'line', 'text'].includes(el.tagName.toLowerCase())) {
        if (cs.fill !== 'none') props.push(['fill', cs.fill]);
        if (cs.stroke !== 'none') props.push(['stroke', cs.stroke]);
      }
      for (const [prop, value] of props) {
        const c = parse(value);
        if (!c || c.a === 0) continue;
        if (!known.has(c.hex)) off.push({ el: name(el), prop, value });
      }
    }
    return { viewport: { w: window.innerWidth, h: window.innerHeight }, buttons, texts, offPalette: off };
  }, palette);
}

/** De-duplicated summary of off-palette colours. */
export function offPaletteSummary(a: AuditResult): string[] {
  return [...new Set(a.offPalette.map((o) => `${o.prop} ${o.value} on ${o.el}`))];
}
