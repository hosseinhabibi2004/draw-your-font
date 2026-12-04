'use strict';
// Right-to-left previews drawn from the placed glyph vectors, using the same
// joining logic the finished font encodes (persian.shape).
const sharp = require('sharp');
const fa = require('./persian');
const { UPM } = require('./metrics-fa');

const W = 1280, M = 40;
const SAMPLE = 'سلام دنیا! این یک نمونهٔ خط دست‌نویس من است.\nبه‌نام خداوند جان و خرد\n۱۲۳۴۵۶۷۸۹۰';

function pick(glyphs, g) {
  const k = `${g.ch}/${g.form}`;
  return glyphs[k] || glyphs[`${g.ch}/isol`] || glyphs[g.ch] || null;
}

const isDigit = (c) => /[0-9۰-۹٠-٩]/.test(c);

// A word -> placed pieces. Digit runs keep left-to-right order inside the RTL line (bidi).
function wordPieces(glyphs, word) {
  const shaped = fa.shape(word);
  const pieces = [];
  let run = null;
  for (const g of shaped) {
    if (g.ch === '\u200c') continue;
    const gl = pick(glyphs, g);
    const piece = { adv: gl ? gl.advance : 400, d: gl && gl.d };
    if (isDigit(g.ch)) {
      if (!run) { run = []; pieces.push({ ltr: run }); }
      run.push(piece);
    } else { run = null; pieces.push(piece); }
  }
  return pieces;
}
const pieceW = (p) => (p.ltr ? p.ltr.reduce((a, q) => a + q.adv, 0) : p.adv);

function layout(glyphs, text, size, y0, xRight, maxW) {
  const k = size / UPM;
  const space = 260 * k;
  const words = text.split(/ +/).filter(Boolean).map((w) => {
    const pieces = wordPieces(glyphs, w);
    return { pieces, w: pieces.reduce((a, p) => a + pieceW(p), 0) * k };
  });
  const lines = [];
  let cur = [], curW = 0;
  for (const w of words) {
    if (cur.length && curW + space + w.w > maxW) { lines.push(cur); cur = []; curW = 0; }
    curW += (cur.length ? space : 0) + w.w;
    cur.push(w);
  }
  if (cur.length) lines.push(cur);
  const frags = [];
  let y = y0;
  const put = (p, x) => p.d && frags.push(`<path transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${k.toFixed(4)},${(-k).toFixed(4)})" d="${p.d}" fill="#111" fill-rule="evenodd"/>`);
  lines.forEach((line, li) => {
    let x = xRight;
    line.forEach((w, wi) => {
      if (wi) x -= space;
      for (const p of w.pieces) {
        if (p.ltr) {
          const total = pieceW(p) * k;
          let px = x - total;
          for (const q of p.ltr) { put(q, px); px += q.adv * k; }
          x -= total;
        } else { x -= p.adv * k; put(p, x); }
      }
    });
    if (li < lines.length - 1) y += size * 1.45;
  });
  return { frags, height: y - y0 };
}

async function renderFaPreview(manifest, file, { text, sizes = [72, 44, 28, 18] } = {}) {
  const lines = (text || SAMPLE).split('\n');
  const frags = [];
  let y = M;
  for (const size of sizes) {
    for (const line of lines) {
      y += size * 1.15;
      const out = layout(manifest.glyphs, line, size, y, W - M, W - 2 * M);
      frags.push(...out.frags);
      y += out.height + size * 0.75;
    }
    y += size * 0.3;
  }
  const svg = `<svg width="${W}" height="${Math.ceil(y + M)}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/>${frags.join('')}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

// every drawn form on a baseline, labeled with code point + form (ASCII only: no font needed)
async function renderFaGlyphSheet(manifest, file) {
  const keys = Object.keys(manifest.glyphs);
  const cell = 130, cols = 8, k = 70 / UPM * 1.2;
  const frags = [];
  keys.forEach((key, i) => {
    const col = cols - 1 - (i % cols), row = Math.floor(i / cols);
    const cx = col * cell + 10, cy = row * cell, base = cy + 75;
    const [ch, form = ''] = key.split('/');
    const label = `U+${ch.codePointAt(0).toString(16).toUpperCase()} ${form}`.replace(/ $/, '');
    frags.push(
      `<line x1="${cx}" y1="${base}" x2="${cx + cell - 20}" y2="${base}" stroke="#bbe"/>`,
      `<text x="${cx}" y="${cy + 120}" font-family="sans-serif" font-size="11" fill="#888">${label}</text>`,
      `<path transform="translate(${cx + 14},${base}) scale(${k},${-k})" d="${manifest.glyphs[key].d}" fill="#111" fill-rule="evenodd"/>`
    );
  });
  const svg = `<svg width="${cols * cell + 20}" height="${Math.ceil(keys.length / cols) * cell + 20}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/>${frags.join('')}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

module.exports = { renderFaPreview, renderFaGlyphSheet };
