// Minimal GIF89a encoder for animated previews (no dependency).
// Frames are RGBA buffers rendered on an opaque background; one shared 256-colour palette.

/** Popularity palette over 15-bit colour buckets, averaged per bucket. */
function buildPalette(frames) {
  const count = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (const f of frames) {
    for (let i = 0; i < f.length; i += 4) {
      const k = ((f[i] >> 3) << 10) | ((f[i + 1] >> 3) << 5) | (f[i + 2] >> 3);
      count[k]++; sr[k] += f[i]; sg[k] += f[i + 1]; sb[k] += f[i + 2];
    }
  }
  const keys = [];
  for (let k = 0; k < 32768; k++) if (count[k]) keys.push(k);
  keys.sort((a, b) => count[b] - count[a]);
  const pal = keys.slice(0, 256).map((k) => [Math.round(sr[k] / count[k]), Math.round(sg[k] / count[k]), Math.round(sb[k] / count[k])]);
  while (pal.length < 256) pal.push([0, 0, 0]);
  return pal;
}

function indexFrame(f, pal, cache) {
  const out = new Uint8Array(f.length / 4);
  for (let i = 0, p = 0; i < f.length; i += 4, p++) {
    const k = ((f[i] >> 3) << 10) | ((f[i + 1] >> 3) << 5) | (f[i + 2] >> 3);
    let v = cache[k];
    if (v < 0) {
      const r = f[i], g = f[i + 1], b = f[i + 2];
      let best = 0, bd = Infinity;
      for (let j = 0; j < 256; j++) {
        const dr = pal[j][0] - r, dg = pal[j][1] - g, db = pal[j][2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bd) { bd = d; best = j; }
      }
      v = cache[k] = best;
    }
    out[p] = v;
  }
  return out;
}

/** LZW in the GIF variant (same code-size rules as omggif). */
function lzw(idx, minCode = 8) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1, dict = new Map();
  const out = [];
  let cur = 0, bits = 0;
  const put = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  put(clear);
  let prefix = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = prefix * 256 + k, v = dict.get(key);
    if (v !== undefined) { prefix = v; continue; }
    put(prefix);
    if (next === 4096) { put(clear); next = eoi + 1; size = minCode + 1; dict = new Map(); }
    else { if (next >= 1 << size) size++; dict.set(key, next++); }
    prefix = k;
  }
  put(prefix); put(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}

/** frames: RGBA Buffers (w*h*4). delayCs: delay per frame in 1/100 s. Loops forever. */
export function encodeGif(frames, w, h, delayCs) {
  const pal = buildPalette(frames);
  const cache = new Int16Array(32768).fill(-1);
  const b = [];
  const u16 = (n) => b.push(n & 255, (n >> 8) & 255);
  b.push(...Buffer.from('GIF89a')); u16(w); u16(h); b.push(0xf7, 0, 0);
  for (const [r, g, bl] of pal) b.push(r, g, bl);
  b.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0, 0, 0);
  for (const f of frames) {
    b.push(0x21, 0xf9, 0x04, 0x04); u16(delayCs); b.push(0, 0);
    b.push(0x2c); u16(0); u16(0); u16(w); u16(h); b.push(0);
    b.push(8);
    const data = lzw(indexFrame(f, pal, cache));
    for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); b.push(n); for (let j = 0; j < n; j++) b.push(data[i + j]); }
    b.push(0);
  }
  b.push(0x3b);
  return Buffer.from(b);
}
