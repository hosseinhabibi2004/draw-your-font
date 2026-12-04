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
const isFaLetter = (c) => /[\u0621-\u064A\u066E-\u06D3]/.test(c);
const isLatinLetter = (c) => /[A-Za-z]/.test(c);

// A word -> glyph pieces in visual left-to-right order. Persian words are
// reversed; digit runs inside them keep left-to-right order (minimal bidi).
function wordVisual(glyphs, word, dir) {
  const liga = !!glyphs['لا/isol'];
  const items = [];
  let run = null;
  for (const g of fa.shape(word, { liga })) {
    if (g.ch === '\u200c') continue;
    const gl = pick(glyphs, g);
    const piece = { adv: gl ? gl.advance : 400, d: gl && gl.d };
    if (dir === 'rtl' && isDigit(g.ch)) {
      if (!run) { run = []; items.push({ run }); }
      run.push(piece);
    } else { run = null; items.push(piece); }
  }
  if (dir === 'rtl') items.reverse();
  return items.flatMap((i) => i.run || [i]);
}

function layout(glyphs, text, size, y0, xRight, maxW) {
  const k = size / UPM;
  const space = 260 * k;
  const firstStrong = [...text].find((c) => isFaLetter(c) || isLatinLetter(c));
  const base = firstStrong && isLatinLetter(firstStrong) ? 'ltr' : 'rtl';
  // direction per word: strong letters decide; digits/punctuation follow the previous word
  let prev = base;
  const words = text.split(/ +/).filter(Boolean).map((w) => {
    const dir = [...w].some(isFaLetter) ? 'rtl' : [...w].some(isLatinLetter) ? 'ltr' : prev;
    prev = dir;
    const pieces = wordVisual(glyphs, w, dir);
    return { dir, pieces, w: pieces.reduce((a, p) => a + p.adv, 0) * k };
  });
  // wrap in logical order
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
  lines.forEach((line, li) => {
    // runs of same-direction words, then visual order for the paragraph direction
    const runs = [];
    for (const w of line) {
      const last = runs[runs.length - 1];
      if (last && last.dir === w.dir) last.words.push(w); else runs.push({ dir: w.dir, words: [w] });
    }
    const ordered = (base === 'rtl' ? [...runs].reverse() : runs)
      .flatMap((r) => (r.dir === 'rtl' ? [...r.words].reverse() : r.words));
    const total = ordered.reduce((a, w) => a + w.w, 0) + space * (ordered.length - 1);
    let x = base === 'rtl' ? xRight - total : xRight - maxW;
    ordered.forEach((w, wi) => {
      if (wi) x += space;
      for (const p of w.pieces) {
        if (p.d) frags.push(`<path transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${k.toFixed(4)},${(-k).toFixed(4)})" d="${p.d}" fill="#111" fill-rule="evenodd"/>`);
        x += p.adv * k;
      }
    });
    if (li < lines.length - 1) y += size * 1.45;
  });
  return { frags, height: y - y0 };
}

const SAMPLE_BI = 'سلام دنیا! Hello World, این خط من است.\nThe quick brown fox jumps over the lazy dog.\nسال ۱۴۰۵ = 2026 | ۰۱۲۳۴۵۶۷۸۹ 0123456789';

async function renderFaPreview(manifest, file, { text, sizes = [60, 38, 26, 18] } = {}) {
  const bilingual = !!(manifest.glyphs.A || manifest.glyphs.a);
  const lines = (text || (bilingual ? SAMPLE_BI : SAMPLE)).split('\n');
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
    const [ch, form = ''] = fa.splitKey(key);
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
