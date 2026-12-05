'use strict';
// Whole-word handwriting -> per-letter samples taken from the natural flow of the pen.
// We know each word's letters, so we find where the pen passes from one letter to
// the next by dynamic programming: cuts go where the ink is thin (connectors, pen
// lifts) and give every letter about the width a Persian letter of that kind has.
const fa = require('./persian');
const { A4 } = require('./cells');

const WORDS = { ROWS: 12, COLS: 2, M: 40, HEAD: 84 };
const ZWNJ = '‌';

function wordBox(width, height, i) {
  const { ROWS, COLS, M, HEAD } = WORDS;
  const sx = width / A4.w, sy = height / A4.h;
  const W = A4.w - 2 * M, CW = W / COLS, RH = (A4.h - 2 * M - HEAD) / ROWS;
  const col = COLS - 1 - (i % COLS), row = Math.floor(i / COLS);
  const x = M + col * CW, y = M + HEAD + row * RH;
  return { x: Math.round(x * sx), y: Math.round(y * sy), x1: Math.round((x + CW - 4) * sx), y1: Math.round((y + RH - 4) * sy) };
}

// letters of a word in logical order with their joining form
function lettersOf(word) {
  const chunks = []; let buf = '';
  for (const c of [...word.normalize('NFC')]) { if (c === ZWNJ || c === ' ') { if (buf) chunks.push(buf); buf = ''; } else buf += c; }
  if (buf) chunks.push(buf);
  const out = [];
  for (const ch of chunks) for (const l of fa.shape(ch)) out.push({ ch: l.ch, form: l.form });
  return out;
}

// the drawn base shape a letter has once its dots are removed
const BASE = { 'ب': 'ٮ', 'پ': 'ٮ', 'ت': 'ٮ', 'ث': 'ٮ', 'ن': 'ٮ', 'ی': 'ٮ', 'ج': 'ح', 'چ': 'ح', 'خ': 'ح', 'ش': 'س', 'ض': 'ص', 'ظ': 'ط', 'غ': 'ع', 'ف': 'ڡ', 'ق': 'ڡ', 'ذ': 'د', 'ز': 'ر', 'ژ': 'ر', 'آ': 'ا', 'ة': 'ه' };
function drawnLabel(ch, form) {
  if (ch === 'ن' && (form === 'isol' || form === 'fina')) return 'ں/' + form;
  if (ch === 'ی' && (form === 'isol' || form === 'fina')) return 'ی/' + form;
  if (ch === 'ق' && (form === 'isol' || form === 'fina')) return 'ٯ/' + form;
  const b = BASE[ch] || ch;
  if (fa.isSkel(b)) return b + '/' + form;
  return form === 'isol' ? b : b + '/' + form;
}

function components(mask, w, h) {
  const lab = new Int32Array(w * h).fill(-1), comps = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || lab[i] >= 0) continue;
    const id = comps.length, st = [i]; lab[i] = id;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    while (st.length) {
      const j = st.pop(), x = j % w, y = (j / w) | 0; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const k = Y * w + X; if (mask[k] && lab[k] < 0) { lab[k] = id; st.push(k); }
      }
    }
    comps.push({ id, x0, y0, x1, y1, area });
  }
  return { lab, comps };
}

/**
 * @param {Uint8Array} ink word-cell ink mask (1 = ink)
 * @param {(ch:string,form:string)=>number} widthOf expected ink width (any unit) of a letter form
 */
function cutWord(ink, w, h, word, widthOf) {
  const { lab, comps } = components(ink, w, h);
  if (!comps.length) return { ok: false, why: 'empty' };
  const maxA = Math.max(...comps.map((c) => c.area));
  const bh = Math.max(...comps.map((c) => c.y1)) - Math.min(...comps.map((c) => c.y0));
  const isDot = (c) => c.area < 0.06 * maxA && (c.x1 - c.x0) < 0.45 * bh && (c.y1 - c.y0) < 0.45 * bh;
  const dots = comps.filter(isDot), body = comps.filter((c) => !isDot(c));
  if (!body.length) return { ok: false, why: 'no body' };
  const letters = lettersOf(word);
  const N = letters.length;
  let bx0 = w, bx1 = 0;
  for (const c of body) { bx0 = Math.min(bx0, c.x0); bx1 = Math.max(bx1, c.x1); }
  const isBody = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (lab[i] >= 0 && !isDot(comps[lab[i]])) isBody[i] = 1;
  // column profile + baseline + pen
  const prof = new Float64Array(w); const rows = new Float64Array(h);
  for (let y = 0; y < h; y++) for (let x = bx0; x <= bx1; x++) if (isBody[y * w + x]) { prof[x]++; rows[y]++; }
  let base = 0; for (let y = 0; y < h; y++) if (rows[y] > rows[base]) base = y;
  const th = [];
  for (let x = bx0; x <= bx1; x++) if (prof[x]) th.push(prof[x]);
  th.sort((a, b) => a - b);
  const pen = Math.max(2, th[Math.floor(th.length * 0.25)] || 3);
  if (N === 1) return { ok: true, letters, cuts: [], bx0, bx1, base, pen, dots, body, lab, comps, isBody };
  const exp = letters.map((l) => widthOf(l.ch, l.form) || 1);
  const sum = exp.reduce((a, b) => a + b, 0), total = bx1 - bx0 + 1;
  const ew = exp.map((e) => (e / sum) * total);
  // DP: cuts[k] = x position (descending from bx1 side). state: x = right edge of letter k (letter k spans [cut_k, cut_{k-1}])
  const xs = []; for (let x = bx0 + 1; x <= bx1; x++) xs.push(x);
  const INF = 1e18, mu = 1.2;
  const cutCost = (x) => mu * (prof[x] / pen);
  // f[k][x] = best cost with k letters placed, last letter's left edge at x (letters placed from the right)
  let prev = new Map(); prev.set(bx1 + 1, 0);
  const choice = [];
  for (let k = 0; k < N; k++) {
    const next = new Map(), back = new Map();
    const lastLetter = k === N - 1;
    const cand = lastLetter ? [bx0] : xs;
    for (const x of cand) {
      let best = INF, from = -1;
      for (const [px, pc] of prev) {
        const wdt = px - x; if (wdt < 0.25 * ew[k] || wdt > 2.2 * ew[k]) continue;
        const c = pc + ((wdt - ew[k]) / (0.6 * ew[k] + 0.05 * total)) ** 2 + (lastLetter ? 0 : cutCost(x));
        if (c < best) { best = c; from = px; }
      }
      if (from >= 0) { next.set(x, best); back.set(x, from); }
    }
    choice.push(back); prev = next;
    if (!prev.size) return { ok: false, why: `no way to place letter ${k + 1} of ${N}` };
  }
  let x = bx0; const cuts = [];
  for (let k = N - 1; k >= 0; k--) { const from = choice[k].get(x); cuts.unshift(from); x = from; }
  // cuts[k] = right edge+1 of letter k; letters[k] spans [cuts[k+1], cuts[k]-1]
  const edges = [...cuts, bx0];
  const segs = letters.map((l, k) => ({ ...l, x0: edges[k + 1], x1: edges[k] - 1 }));
  return { ok: true, letters, segs, bx0, bx1, base, pen, dots, body, lab, comps, isBody, cost: prev.get(bx0) };
}


/**
 * Cut every Persian word on the word sheet into per-letter samples.
 * Returns blobs/labels compatible with the cell capture (one sample per drawn label: the
 * one of median width) plus alefPx, the writer's own alef height in these pages.
 */
async function captureWords(photos, dir, { delta, cap } = {}) {
  const fs = require('fs'), path = require('path'), sharp = require('sharp');
  const { binarize } = require('./capture');
  const { WORD_ITEMS } = require('./template-fa');
  const PER = WORDS.ROWS * WORDS.COLS, pad = 8;
  fs.mkdirSync(path.join(dir, 'crops'), { recursive: true });
  const widthOf = (ch, form) => { const e = fa.expected(ch, form); return e ? Math.max(0.15, e.xMax - e.xMin) : 0.6; };
  const samples = new Map(); // label -> [{w, png, y0, base, size, ...}]
  const alefs = [];
  let bad = 0, used = 0;
  for (let p = 0; p < Math.ceil(WORD_ITEMS.length / PER) && p < photos.length; p++) {
    const { ink, width, height } = await binarize(photos[p], { delta, cap });
    for (let i = 0; i < PER; i++) {
      const word = WORD_ITEMS[p * PER + i];
      if (!word || /[A-Za-z0-9۰-۹]/.test(word)) continue;
      const b = wordBox(width, height, i), w = b.x1 - b.x, h = b.y1 - b.y;
      const m = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = ink[(b.y + y) * width + b.x + x];
      const r = cutWord(m, w, h, word, widthOf);
      if (!r.ok) { bad++; continue; }
      used++;
      for (const s of r.segs || [{ ...r.letters[0], x0: r.bx0, x1: r.bx1 }]) {
        let y0 = h, y1 = -1, x0 = w, x1 = -1;
        for (let y = 0; y < h; y++) for (let x = s.x0; x <= s.x1; x++) if (r.isBody[y * w + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; }
        if (y1 < 0 || x1 - x0 < 3) continue;
        const label = drawnLabel(s.ch, s.form), L = fa.parseLabel(label);
        if (!L || L.error) continue;
        const cw = x1 - x0 + 1 + 2 * pad, chh = y1 - y0 + 1 + 2 * pad, px = Buffer.alloc(cw * chh, 255);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (r.isBody[y * w + x]) px[(y - y0 + pad) * cw + x - x0 + pad] = 0;
        const rec = { label, cw, chh, px, base: r.base - y0 + pad, up: r.base - y0, w: x1 - x0 + 1 };
        if (!samples.has(label)) samples.set(label, []);
        samples.get(label).push(rec);
        if (s.ch === 'ا' || s.ch === 'ل') alefs.push(r.base - y0);
      }
    }
  }
  const blobs = [], labels = {};
  let id = 0;
  for (const [label, arr] of samples) {
    arr.sort((a, b) => a.w - b.w);
    const rec = arr[arr.length >> 1];
    const crop = path.join('crops', `w${id}.png`);
    await sharp(rec.px, { raw: { width: rec.cw, height: rec.chh, channels: 1 } }).png().toFile(path.join(dir, crop));
    blobs.push({ id: `w${id}`, photo: photos[0], row: 0, box: {}, crop, cropSize: { width: rec.cw, height: rec.chh }, frame: { baselineRow: rec.base, alefPx: 0 }, fromWord: true, samples: arr.length });
    labels[`w${id}`] = label;
    id++;
  }
  alefs.sort((a, b) => a - b);
  const alefPx = alefs.length ? alefs[alefs.length >> 1] : 0;
  for (const b of blobs) b.frame.alefPx = alefPx;
  return { blobs, labels, alefPx, wordsUsed: used, wordsFailed: bad };
}

module.exports = { WORDS, wordBox, lettersOf, drawnLabel, cutWord, captureWords, BASE };
