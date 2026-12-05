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

async function skeletonOf(png) {
  const { w, h, ink } = await load(png);
  const sm = smooth(ink, w, h);
  let area = 0; for (const v of sm) area += v;
  const sk = thin(sm, w, h);
  let len = 0; for (const v of sk) len += v;
  return { w, h, sk, area, len, thickness: len ? area / len : 0 };
}

async function restroke(S, r) {
  const { w, h, sk } = S;
  const out = Buffer.alloc(w * h, 255);
  const R = Math.max(1, r), ri = Math.ceil(R);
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
