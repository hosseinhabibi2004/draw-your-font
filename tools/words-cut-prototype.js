'use strict';
// EXPERIMENT (not used by the build): cuts handwritten words at baseline connectors. Matched only 7 of 38 real words; see notes in the commit message.
// Whole-word samples -> per-letter samples taken from natural handwriting flow.
// Persian is written joined, so the shape of a letter depends on how the pen
// arrived and left. We know every word's letters, so we cut each handwritten
// word at its connecting strokes and give every piece to its letter+form.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const fa = require('../src/persian');
const { binarize } = require('../src/capture');
const { A4 } = require('../src/cells');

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

// join groups of a word, in logical (right-to-left) order: [[{ch,form}...], ...]
function groupsOf(word) {
  const parts = word.split(ZWNJ).join(ZWNJ);
  const letters = [];
  const chars = [...word.normalize('NFC')];
  const shaped = fa.shape(word.replace(/[‌ ]/g, ''));
  // fa.shape drops nothing important; map positions to the word without ZWNJ/spaces
  const clean = chars.filter((c) => c !== ZWNJ && c !== ' ');
  // cut positions: after ZWNJ or space the join breaks
  const brk = new Set(); let n = 0;
  for (const c of chars) { if (c === ZWNJ || c === ' ') brk.add(n - 1); else n++; }
  // reshape each break-separated chunk on its own so forms are right
  const out = []; let cur = []; let idx = 0;
  const chunks = []; let buf = '';
  for (const c of chars) { if (c === ZWNJ || c === ' ') { if (buf) chunks.push(buf); buf = ''; } else buf += c; }
  if (buf) chunks.push(buf);
  for (const ch of chunks) {
    const g = fa.shape(ch).filter((x) => !x.skip);
    // split into joined groups: a letter whose form is isol/fina ends its group
    let grp = [];
    for (const l of g) { grp.push(l); if (l.form === 'fina' || l.form === 'isol') { out.push(grp); grp = []; } }
    if (grp.length) out.push(grp);
  }
  return out;
}

async function connectedComponents(mask, w, h) {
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
 * Cut one handwritten word. Returns {segments:[{ch,form,x0,x1}], dots:[comp], baseline, pen, ok, why}
 */
async function cutWord(ink, w, h, word) {
  const { lab, comps } = await connectedComponents(ink, w, h);
  if (!comps.length) return { ok: false, why: 'empty' };
  const maxA = Math.max(...comps.map((c) => c.area));
  const body = comps.filter((c) => c.area >= 0.12 * maxA && (c.x1 - c.x0) > 0.02 * w).sort((a, b) => b.x1 - a.x1); // right to left
  const dots = comps.filter((c) => !body.includes(c));
  const groups = groupsOf(word);
  if (body.length !== groups.length) return { ok: false, why: `${body.length} pieces vs ${groups.length} join groups`, body, dots };
  // baseline: row with most ink in body pieces; pen: median single-run thickness
  const rows = new Float64Array(h);
  const colRuns = (x, id) => { const r = []; let s = -1; for (let y = 0; y <= h; y++) { const on = y < h && lab[y * w + x] === id; if (on && s < 0) s = y; else if (!on && s >= 0) { r.push([s, y - 1]); s = -1; } } return r; };
  for (const c of body) for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id) rows[y]++;
  let base = 0; for (let y = 0; y < h; y++) if (rows[y] > rows[base]) base = y;
  const th = [];
  for (const c of body) for (let x = c.x0; x <= c.x1; x++) { const r = colRuns(x, c.id); if (r.length === 1) th.push(r[0][1] - r[0][0] + 1); }
  th.sort((a, b) => a - b); const pen = th[th.length >> 1] || 4;
  const segments = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const c = body[gi], g = groups[gi], k = g.length;
    if (k === 1) { segments.push({ ...g[0], x0: c.x0, x1: c.x1, comp: c }); continue; }
    // connector runs: columns holding one thin run on the baseline
    const cand = []; let s = -1;
    for (let x = c.x0; x <= c.x1 + 1; x++) {
      let ok = false;
      if (x <= c.x1) { const r = colRuns(x, c.id); ok = r.length === 1 && (r[0][1] - r[0][0] + 1) <= 1.7 * pen && Math.abs((r[0][0] + r[0][1]) / 2 - base) <= 1.0 * pen; }
      if (ok && s < 0) s = x; else if (!ok && s >= 0) { if (x - s >= 0.7 * pen) cand.push({ x0: s, x1: x - 1, len: x - s }); s = -1; }
    }
    if (cand.length < k - 1) return { ok: false, why: `piece ${gi + 1}: ${cand.length} connectors for ${k} letters`, body, dots };
    // pick the k-1 longest, keep left-to-right order, enforce spacing >= 2.5 pen
    const pick = [];
    for (const cd of [...cand].sort((a, b) => b.len - a.len)) {
      const mid = (cd.x0 + cd.x1) / 2;
      if (pick.every((p) => Math.abs(p.mid - mid) >= 2.5 * pen)) pick.push({ ...cd, mid });
      if (pick.length === k - 1) break;
    }
    if (pick.length < k - 1) return { ok: false, why: `piece ${gi + 1}: connectors too close`, body, dots };
    pick.sort((a, b) => b.mid - a.mid); // right to left
    let right = c.x1;
    for (let li = 0; li < k; li++) {
      const cut = li < k - 1 ? Math.round(pick[li].mid) : c.x0;
      segments.push({ ...g[li], x0: cut, x1: right, comp: c });
      right = cut;
    }
  }
  return { ok: true, segments, dots, base, pen, body };
}

module.exports = { WORDS, wordBox, groupsOf, cutWord, connectedComponents };
