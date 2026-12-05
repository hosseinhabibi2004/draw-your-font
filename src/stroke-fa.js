'use strict';
// Pen-pressure normaliser. Handwriting from a tablet (or a soft pencil) has
// thick and thin parts; joined letters then meet with steps and sharp corners.
// We thin every glyph to its centre line, then re-draw it with ONE round pen
// of the same width for every glyph, so connections are seamless.
const sharp = require('sharp');

async function load(png) {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, ink: Uint8Array.from(data, (v) => (v < 128 ? 1 : 0)) };
}

// light smoothing so edge noise doesn't grow spurs
function smooth(ink, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += ink[(y + dy) * w + x + dx];
    out[y * w + x] = n >= 5 ? 1 : 0;
  }
  return out;
}

function thin(img, w, h) { // Zhang-Suen
  const a = Uint8Array.from(img);
  const P = (x, y) => a[y * w + x];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      const del = [];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        if (!P(x, y)) continue;
        const p2 = P(x, y - 1), p3 = P(x + 1, y - 1), p4 = P(x + 1, y), p5 = P(x + 1, y + 1);
        const p6 = P(x, y + 1), p7 = P(x - 1, y + 1), p8 = P(x - 1, y), p9 = P(x - 1, y - 1);
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (B < 2 || B > 6) continue;
        const s = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
        let A = 0; for (let i = 0; i < 8; i++) if (!s[i] && s[i + 1]) A++;
        if (A !== 1) continue;
        if (pass === 0 ? (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) : (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0)) del.push(y * w + x);
      }
      if (del.length) { changed = true; for (const i of del) a[i] = 0; }
    }
  }
  return a;
}

async function skeletonOf(png, { blobs = false } = {}) {
  const { w, h, ink } = await load(png);
  if (blobs) { // dots: one point per piece (thinning can erase tiny blobs)
    const sk = new Uint8Array(w * h), seen = new Uint8Array(w * h); let area = 0; const comps = [];
    for (let i = 0; i < w * h; i++) {
      if (!ink[i] || seen[i]) continue;
      const st = [i]; seen[i] = 1; let sx = 0, sy = 0, n = 0;
      while (st.length) {
        const j = st.pop(), x = j % w, y = (j / w) | 0; sx += x; sy += y; n++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const k = Y * w + X; if (ink[k] && !seen[k]) { seen[k] = 1; st.push(k); }
        }
      }
      comps.push([Math.round(sx / n), Math.round(sy / n), n]);
    }
    const big = Math.max(0, ...comps.map((c) => c[2]));
    for (const [cx, cy, n] of comps) if (n >= 0.2 * big) { sk[cy * w + cx] = 1; area += n; }
    let len = 0; for (const v of sk) len += v;
    return { w, h, sk, area, len, thickness: len ? area / len : 0 };
  }
  const sm = smooth(ink, w, h);
  let area = 0; for (const v of sm) area += v;
  const sk = thin(sm, w, h);
  let len = 0; for (const v of sk) len += v;
  return { w, h, sk, area, len, thickness: len ? area / len : 0, ink: sm };
}

// closest distance between separate pieces (so neighbouring dots never merge)
function minGap(S) {
  const { w, h, sk } = S, lab = new Int32Array(w * h); const cs = [];
  for (let i = 0; i < w * h; i++) {
    if (!sk[i] || lab[i]) continue;
    const id = cs.length + 1, st = [i]; lab[i] = id; let sx = 0, sy = 0, n = 0;
    while (st.length) {
      const j = st.pop(), x = j % w, y = (j / w) | 0; sx += x; sy += y; n++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const k = Y * w + X; if (sk[k] && !lab[k]) { lab[k] = id; st.push(k); }
      }
    }
    cs.push([sx / n, sy / n]);
  }
  let m = Infinity;
  for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) m = Math.min(m, Math.hypot(cs[a][0] - cs[b][0], cs[a][1] - cs[b][1]));
  return m;
}

async function restroke(S, r, keepApart) {
  if (keepApart) { const g = minGap(S); if (isFinite(g)) r = Math.min(r, 0.4 * g); }
  const { w, h, sk } = S;
  const out = Buffer.alloc(w * h, 255);
  const R = Math.max(1, r), ri = Math.ceil(R);
  // solid heads (the closed loop of و, ه, م...) are thicker than the pen: keep them as written
  if (S.ink && !keepApart) {
    const ro = Math.max(2, Math.round(1.35 * R)), disk = [];
    for (let dy = -ro; dy <= ro; dy++) for (let dx = -ro; dx <= ro; dx++) if (dx * dx + dy * dy <= ro * ro) disk.push([dx, dy]);
    const er = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let ok = 1;
      for (const [dx, dy] of disk) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !S.ink[Y * w + X]) { ok = 0; break; } }
      er[y * w + x] = ok;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!er[y * w + x]) continue;
      for (const [dx, dy] of disk) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 0; }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!sk[y * w + x]) continue;
    for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      if (dx * dx + dy * dy > R * R + 0.25) continue;
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 0;
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
}

module.exports = { skeletonOf, restroke };
