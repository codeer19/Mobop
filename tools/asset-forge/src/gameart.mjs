import { C, RAMP } from './tokens.mjs';
import { uid, ellipseD, circleD, rrectD, starD, r2, place } from './lib.mjs';
import { bloop, slime } from './bloop.mjs';

export const PHONE = { w: 390, h: 844, pxPerMm: 5.57, floorH: 100 }; // 18 mm floor
export const FLOOR_Y = PHONE.h - PHONE.floorH;

/** Chunky cloud. Outline uses a darker tone of the background (background-depth rule). */
export function cloud(x, y, s = 1, { fill = C.cream50, line = C.lilac300 } = {}) {
  const d = `M${x - 70 * s} ${y}C${x - 98 * s} ${y} ${x - 100 * s} ${y - 38 * s} ${x - 66 * s} ${y - 40 * s}` +
    `C${x - 62 * s} ${y - 72 * s} ${x - 18 * s} ${y - 80 * s} ${x - 4 * s} ${y - 54 * s}` +
    `C${x + 14 * s} ${y - 86 * s} ${x + 70 * s} ${y - 74 * s} ${x + 66 * s} ${y - 34 * s}` +
    `C${x + 100 * s} ${y - 34 * s} ${x + 100 * s} ${y} ${x + 70 * s} ${y}Z`;
  return `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${r2(6 * Math.max(s, 0.6))}" stroke-linejoin="round"/>` +
    `<path d="M${x - 50 * s} ${y - 12 * s}L${x + 52 * s} ${y - 12 * s}" fill="none" stroke="${C.lilac100}" stroke-width="${r2(8 * s)}" stroke-linecap="round"/>`;
}

/** Sky for gameplay (calm so Bloop stays readable). worldX shifts parallax content per phone. */
/** Smooth rolling horizon sampled from a sum of sines in world space (continuous across phones). */
function horizon(w, worldX, base, amp, f1, f2, parallax) {
  const pts = [];
  for (let x = -20; x <= w + 20; x += 10) {
    const wx = (x + worldX) * parallax;
    pts.push(`${x} ${r2(base - amp * (0.6 + 0.4 * Math.sin(wx * f1) + 0.25 * Math.sin(wx * f2 + 1.7)))}`);
  }
  return `M-20 ${FLOOR_Y + 2}L${pts.join('L')}L${w + 20} ${FLOOR_Y + 2}Z`;
}

/** Sky for gameplay (calm so Bloop stays readable). worldX = this phone's offset in the shared world. */
export function courtSky(w, h, worldX = 0) {
  const clouds = [[120, 300, 0.9], [520, 210, 1.15], [880, 360, 0.8], [1260, 240, 1.05], [1600, 330, 0.85]]
    .map(([x, y, s]) => [x - worldX * 0.6, y, s]).filter(([x]) => x > -120 && x < w + 120).map(([x, y, s]) => cloud(x, y, s)).join('');
  // top band with a soft wavy lower edge (one of the few allowed sky bands)
  let band = 'M-20 -20L' + (w + 20) + ' -20';
  for (let x = w + 20; x >= -20; x -= 10) band += `L${x} ${r2(h * 0.26 + 14 * Math.sin((x + worldX) * 0.012))}`;
  return `<rect width="${w}" height="${h}" fill="${C.lilac100}"/>` +
    `<path d="${band}Z" fill="${C.lilac300}" opacity="0.5"/>` +
    clouds +
    `<path d="${horizon(w, worldX, FLOOR_Y - 70, 70, 0.006, 0.017, 0.5)}" fill="${C.lilac300}" opacity="0.6"/>` +
    `<path d="${horizon(w, worldX, FLOOR_Y - 20, 46, 0.009, 0.023, 0.8)}" fill="${C.lilac300}" stroke="${C.grape300}" stroke-width="5" stroke-linejoin="round"/>`;
}

/** Sand floor with a team stripe along the front edge. */
export function courtFloor(w, team, worldX = 0) {
  const R = RAMP[team];
  const dots = [];
  for (let i = 0; i < 26; i++) {
    const x = ((i * 97 + 31) % 1600) - (worldX % 1600);
    const y = FLOOR_Y + 24 + ((i * 37) % 44);
    if (x > -20 && x < w + 20) dots.push(`<path d="${ellipseD(x, y, 6 + (i % 3) * 2, 3)}" fill="${C.sand700}" opacity="0.45"/>`);
  }
  return `<rect y="${FLOOR_Y}" width="${w}" height="${PHONE.floorH}" fill="${C.sand500}"/>` +
    `<rect y="${FLOOR_Y + 6}" width="${w}" height="10" fill="${C.sand700}" opacity="0.3"/>` + dots.join('') +
    `<rect y="${PHONE.h - 26}" width="${w}" height="26" fill="${R.base}"/>` +
    `<rect y="${PHONE.h - 26}" width="${w}" height="6" fill="${R.light}"/>` +
    `<path d="M0 ${PHONE.h - 26}L${w} ${PHONE.h - 26}" fill="none" stroke="${C.ink}" stroke-width="4"/>` +
    `<path d="M0 ${FLOOR_Y}L${w} ${FLOOR_Y}" fill="none" stroke="${C.ink}" stroke-width="5"/>`;
}

/**
 * Half of the net drawn at a phone's inner edge. The two halves face each other across the
 * physical seam, so the bezel between the two middle phones *is* the net.
 * side: 'right' (net on the right edge of this phone) | 'left'
 */
export function edgeNet(w, side) {
  const top = FLOOR_Y - 360, postW = 26, meshW = 34;
  const ex = side === 'right' ? w : 0, dir = side === 'right' ? -1 : 1;
  const px = ex + dir * (postW / 2 - 2);                 // half the post is cut by the screen edge
  const mx0 = ex + dir * postW * 0.5, mx1 = mx0 + dir * meshW;
  const meshTop = top + 30, meshBot = top + 200;
  const lines = [];
  for (let y = meshTop + 20; y < meshBot; y += 20) lines.push(`M${Math.min(mx0, mx1)} ${y}L${Math.max(mx0, mx1)} ${y}`);
  for (let k = 1; k < 3; k++) { const x = mx0 + dir * (meshW * k) / 3; lines.push(`M${x} ${meshTop}L${x} ${meshBot}`); }
  const mx = Math.min(mx0, mx1);
  return [
    `<path d="${ellipseD(ex, FLOOR_Y + 3, 40, 7)}" fill="${C.ink}" opacity="0.18"/>`,
    `<path d="${rrectD(mx, meshTop, meshW, meshBot - meshTop, 4)}" fill="${C.cream50}" opacity="0.4"/>`,
    `<path d="${lines.join('')}" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round" opacity="0.75"/>`,
    `<path d="${rrectD(mx, meshTop, meshW, meshBot - meshTop, 4)}" fill="none" stroke="${C.ink}" stroke-width="4"/>`,
    `<path d="${rrectD(mx - 2, meshTop - 10, meshW + 4, 20, 9)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="4"/>`,
    `<path d="${rrectD(px - postW / 2, top, postW, FLOOR_Y - top + 4, 12)}" fill="${C.cream100}" stroke="${C.ink}" stroke-width="5"/>`,
    `<path d="${rrectD(px - postW / 2 + 5 + (dir === 1 ? 4 : 0), top + 16, 7, FLOOR_Y - top - 26, 4)}" fill="${C.cream300}"/>`,
    `<path d="${circleD(px, top, 19)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="5"/>`,
    `<path d="${circleD(px - 6, top - 6, 5)}" fill="${C.cream50}"/>`,
  ].join('');
}

// ---------------- FX ----------------
/** Hit spark in the hitter's team colour. t: 0..1 animation phase */
export function hitSpark(cx, cy, team, t = 0.4, s = 1) {
  const R = RAMP[team];
  const k = 0.6 + t * 0.7, fade = t > 0.75 ? 1 - (t - 0.75) * 4 : 1;
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const r0 = (26 + t * 30) * s, r1 = (48 + t * 46) * s * (i % 2 ? 0.75 : 1);
    return `M${r2(cx + Math.cos(a) * r0)} ${r2(cy + Math.sin(a) * r0)}L${r2(cx + Math.cos(a) * r1)} ${r2(cy + Math.sin(a) * r1)}`;
  }).join('');
  return `<g opacity="${r2(fade)}">` +
    `<path d="${rays}" stroke="${C.ink}" stroke-width="${r2(13 * s)}" stroke-linecap="round"/>` +
    `<path d="${rays}" stroke="${R.light}" stroke-width="${r2(6 * s)}" stroke-linecap="round"/>` +
    (t < 0.6 ? `<path d="${starD(cx, cy, 36 * k * s, 15 * k * s, 6, -75)}" fill="${R.base}" stroke="${C.ink}" stroke-width="${r2(5 * s)}" stroke-linejoin="round"/>` +
      `<path d="${starD(cx, cy, 18 * k * s, 8 * k * s, 6, -75)}" fill="${C.cream50}"/>` : '') +
    `</g>`;
}

/** Slime splat when Bloop hits the floor. t: 0..1 */
export function splat(cx, cy, t = 0.5, ramp = 'lime', s = 1) {
  const R = RAMP[ramp];
  const w = (50 + t * 50) * s, h = (10 + (1 - t) * 8) * s;
  const drops = [[-1, 0.9], [1, 1.1], [-0.6, 1.4], [0.7, 1.6]].map(([dx, sp], i) => {
    const x = cx + dx * (30 + t * 70) * s, y = cy - (Math.sin(Math.min(1, t * 1.3) * Math.PI) * 60 * sp) * s;
    const r = (8 - i) * s * (1 - t * 0.4);
    return `<path d="${circleD(x, y, r)}" fill="${R.base}" stroke="${C.ink}" stroke-width="${r2(4 * s)}"/>`;
  }).join('');
  const blob = `M${cx - w} ${cy}C${cx - w} ${cy - h} ${cx - w * 0.5} ${cy - h * 1.6} ${cx - w * 0.2} ${cy - h * 1.2}C${cx} ${cy - h * 2} ${cx + w * 0.4} ${cy - h * 1.7} ${cx + w * 0.55} ${cy - h * 1.1}C${cx + w * 0.8} ${cy - h * 1.4} ${cx + w} ${cy - h} ${cx + w} ${cy}C${cx + w} ${cy + h * 0.7} ${cx - w} ${cy + h * 0.7} ${cx - w} ${cy}Z`;
  return `<path d="${blob}" fill="${R.base}" stroke="${C.ink}" stroke-width="${r2(5 * s)}" stroke-linejoin="round"/>` +
    `<path d="M${cx - w * 0.6} ${cy - h * 0.5}Q${cx - w * 0.3} ${cy - h * 1.1} ${cx} ${cy - h * 0.8}" fill="none" stroke="${R.light}" stroke-width="${r2(5 * s)}" stroke-linecap="round"/>` + drops;
}

/** Dust puff (floor contact, landing). */
export function puff(cx, cy, t = 0.5, s = 1) {
  return [[-1, 0], [1, 0], [0, -0.6]].map(([dx, dy], i) => {
    const r = (14 - i * 2) * s * (0.6 + t * 0.6);
    return `<path d="${circleD(cx + dx * (20 + t * 40) * s, cy + dy * (12 + t * 20) * s - t * 10 * s, r)}" fill="${C.cream50}" stroke="${C.sand700}" stroke-width="${r2(4 * s)}" opacity="${r2(1 - t * 0.7)}"/>`;
  }).join('');
}

/** Motion trail behind a moving Bloop: fading lime ghosts along a path. pts = [[x,y,r],...] oldest first */
export function trail(pts) {
  return pts.map(([x, y, r], i) => `<path d="${circleD(x, y, r)}" fill="${C.lime300}" opacity="${r2(0.15 + (i / pts.length) * 0.35)}"/>`).join('');
}

/** Flick hint: the swipe a finger just made. */
export function flickStroke(x0, y0, x1, y1) {
  const mx = (x0 + x1) / 2 + (y1 - y0) * 0.15, my = (y0 + y1) / 2 - (x1 - x0) * 0.15;
  const a = Math.atan2(y1 - my, x1 - mx);
  const ah = (s) => `${r2(x1 + Math.cos(a + s * 2.5) * 22)} ${r2(y1 + Math.sin(a + s * 2.5) * 22)}`;
  return `<path d="M${x0} ${y0}Q${r2(mx)} ${r2(my)} ${x1} ${y1}M${ah(1)}L${x1} ${y1}L${ah(-1)}" fill="none" stroke="${C.ink}" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" opacity="0.18"/>` +
    `<path d="M${x0} ${y0}Q${r2(mx)} ${r2(my)} ${x1} ${y1}M${ah(1)}L${x1} ${y1}L${ah(-1)}" fill="none" stroke="${C.cream50}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 18"/>` +
    `<path d="${circleD(x0, y0, 16)}" fill="${C.cream50}" opacity="0.7" stroke="${C.ink}" stroke-width="4"/>`;
}

/** Confetti for victory (reward palette + winning team colour). */
export function confetti(w, h, team, n = 40, seed = 7) {
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const cols = [C.sunny500, C.sunny300, C.cream50, RAMP[team].base, RAMP[team].light, C.lime300];
  return Array.from({ length: n }, (_, i) => {
    const x = rnd() * w, y = rnd() * h, c = cols[i % cols.length], rot = rnd() * 180;
    return i % 3 === 0
      ? `<path d="${circleD(x, y, 6 + rnd() * 4)}" fill="${c}" stroke="${C.ink}" stroke-width="3"/>`
      : `<path d="${rrectD(x - 9, y - 5, 18, 10, 4)}" transform="rotate(${r2(rot)} ${r2(x)} ${r2(y)})" fill="${c}" stroke="${C.ink}" stroke-width="3"/>`;
  }).join('');
}

/** Sparkle (4-point reward star). */
export const sparkle = (x, y, r, fill = C.sunny300) =>
  `<path d="${starD(x, y, r, r * 0.34, 4)}" fill="${fill}" stroke="${C.ink}" stroke-width="${r2(Math.max(3, r * 0.18))}" stroke-linejoin="round"/>`;

/** Flat sunburst rays. */
export function rays(cx, cy, R, n, color, opacity = 1) {
  const p = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = a0 + Math.PI / n;
    p.push(`M${cx} ${cy}L${r2(cx + Math.cos(a0) * R)} ${r2(cy + Math.sin(a0) * R)}L${r2(cx + Math.cos(a1) * R)} ${r2(cy + Math.sin(a1) * R)}Z`);
  }
  return `<path d="${p.join('')}" fill="${color}" opacity="${opacity}"/>`;
}

/** Menu / lobby background: grape sky, soft rays, rolling jelly hills. */
export function menuBackground(w = 390, h = 844, { raysY = 300, hills = true } = {}) {
  const clip = uid('bg');
  const hill = (y, col, line, amp, ph) => {
    let d = `M-20 ${h}L-20 ${y}`;
    for (let x = -20; x < w + 40; x += 130) d += `C${x + 30} ${y - amp * (1 + ((x / 130 + ph) % 2) * 0.4)} ${x + 100} ${y - amp * (1 + ((x / 130 + ph + 1) % 2) * 0.4)} ${x + 130} ${y}`;
    return `<path d="${d}L${w + 40} ${h}Z" fill="${col}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>`;
  };
  return `<clipPath id="${clip}"><rect width="${w}" height="${h}"/></clipPath><g clip-path="url(#${clip})">` +
    `<rect width="${w}" height="${h}" fill="${C.grape500}"/>` +
    rays(w / 2, raysY, h * 1.2, 18, C.grape300, 0.18) +
    `<path d="${circleD(w / 2, raysY, w * 0.5)}" fill="${C.grape300}" opacity="0.2"/>` +
    (hills ? hill(h * 0.74, C.grape700, C.grape900, 26, 0) + hill(h * 0.82, C.grape900, C.ink, 18, 1) : '') +
    `</g>`;
}

export { bloop, slime, place };
