'use strict';
// Persian cells: the writer stretches a connecting stroke to reach the printed
// join tick, but a real connector is short. Find the flat, constant-width run
// at a joining edge (on the baseline, nothing else in those columns) and cut
// it down to a short standard connector. Only the stretched part is removed;
// the letter's own shape (teeth, bowls, loops, flat bodies) stays.
const sharp = require('sharp');
const fa = require('./persian');

const KEEP = 0.12;   // connector left on each joining side, in alef heights
const LIMIT = 0.25;  // a flat run shorter than this is the letter's own, leave it

async function trimConnectors(png, blob, pad, label) {
  if (!blob.frame || fa.isLatinish(label.ch)) return { png, cut: 0 };
  const j = fa.joinsOf(label.ch, label.form);
  if (!j.left && !j.right) return { png, cut: 0 };
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, al = blob.frame.alefPx, base = blob.frame.baselineRow;
  const runs = [];
  for (let x = 0; x < W; x++) {
    const r = []; let s = -1;
    for (let y = 0; y <= H; y++) {
      const on = y < H && data[y * W + x] < 128;
      if (on && s < 0) s = y; else if (!on && s >= 0) { r.push([s, y - 1]); s = -1; }
    }
    runs.push(r);
  }
  const inkCols = runs.map((r, i) => (r.length ? i : -1)).filter((i) => i >= 0);
  if (!inkCols.length) return { png, cut: 0 };
  const first = inkCols[0], last = inkCols[inkCols.length - 1];
  const flat = (x, t0) => {
    const r = runs[x];
    if (r.length !== 1) return false;
    const th = r[0][1] - r[0][0] + 1, c = (r[0][0] + r[0][1]) / 2;
    return th <= 1.6 * t0 + 1 && Math.abs(c - base) <= 0.07 * al;
  };
  const scan = (from, step) => {
    const t = [];
    for (let k = 0; k < 4; k++) { const r = runs[from + step * k]; if (r && r.length === 1) t.push(r[0][1] - r[0][0] + 1); }
    if (!t.length) return 0;
    t.sort((a, b) => a - b);
    const t0 = t[t.length >> 1];
    let n = 0;
    for (let x = from; x >= first && x <= last && flat(x, t0); x += step) n++;
    return n;
  };
  // where the baseline-hugging ink starts/ends: raised strokes (the kaf slant) may overhang
  const onBase = (x) => runs[x].some(([a, b]) => b >= base - 0.12 * al && a <= base + 0.10 * al);
  const baseExt = (lo, hi) => {
    let l = -1, r = -1;
    for (let x = lo; x <= hi; x++) if (onBase(x)) { if (l < 0) l = x; r = x; }
    return l < 0 ? [lo, hi] : [l, r];
  };
  // vertical centre of the baseline stroke at a join edge (px, crop rows)
  const joinY = (xc, step) => {
    const ys = [];
    for (let k = 0; k < 4; k++) {
      for (const [a, b] of (runs[xc + step * k] || [])) {
        if (b >= base - 0.12 * al && a <= base + 0.10 * al) ys.push((a + b) / 2);
      }
    }
    return ys.length ? ys.reduce((u, v) => u + v, 0) / ys.length : null;
  };
  const width = last - first + 1;
  let cutL = 0, cutR = 0;
  const keep = Math.round(KEEP * al), lim = LIMIT * al;
  let sL = j.left ? scan(first, 1) : 0, sR = j.right ? scan(last, -1) : 0;
  const whole = (n) => n >= width - 2;
  if (whole(sL) || whole(sR)) {
    // a flat body (ب in the middle, etc.): cap its total width instead
    const e = fa.expected(label.ch, label.form);
    const target = Math.max(0.3, e ? (e.xMax - e.xMin) * 1.25 : 0.6) * al;
    const extra = width - target;
    if (extra > 0) {
      const sides = (j.left ? 1 : 0) + (j.right ? 1 : 0);
      if (j.left) cutL = Math.round(extra / sides);
      if (j.right) cutR = Math.round(extra / sides);
    }
  } else {
    if (sL > lim) cutL = sL - keep;
    if (sR > lim) cutR = sR - keep;
  }
  if (cutL <= 0 && cutR <= 0) {
    const [l, r] = baseExt(first, last);
    return { png, cut: 0, blob: { ...blob, joinX: { l, r }, joinY: { l: joinY(l, 1), r: joinY(r, -1) } } };
  }
  cutL = Math.max(0, cutL); cutR = Math.max(0, cutR);
  const x0 = first + cutL, x1 = last - cutR;
  let y0 = H, y1 = -1;
  for (let x = x0; x <= x1; x++) for (const [a, b] of runs[x]) { if (a < y0) y0 = a; if (b > y1) y1 = b; }
  if (y1 < 0) return { png, cut: 0 };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, cw = w + 2 * pad, chh = h + 2 * pad;
  const px = Buffer.alloc(cw * chh, 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[(y + pad) * cw + x + pad] = data[(y0 + y) * W + x0 + x];
  const out = await sharp(px, { raw: { width: cw, height: chh, channels: 1 } }).png().toBuffer();
  // keep the baseline reference valid for the shrunken crop
  const frame = { ...blob.frame, baselineRow: blob.frame.baselineRow - (y0 - pad) };
  const [bl, br] = baseExt(x0, x1);
  return { png: out, cut: cutL + cutR, blob: { ...blob, cropSize: { width: cw, height: chh }, frame, joinX: { l: bl - x0 + pad, r: br - x0 + pad }, joinY: { l: joinY(bl, 1) === null ? null : joinY(bl, 1) - y0 + pad, r: joinY(br, -1) === null ? null : joinY(br, -1) - y0 + pad } } };
}

module.exports = { trimConnectors };
