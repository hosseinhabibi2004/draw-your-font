'use strict';
// Printable Persian worksheet. Right-to-left grid; every cell shows its
// letter form in Persian (light grey, erased by capture), the baseline, the
// alef-height line, and join ticks marking where connecting strokes end.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { SHEET_FA: S, A4, perPage } = require('./cells');
const fa = require('./persian');

const GREY = '#c8c8c8';
const FONT = path.join(__dirname, 'fonts', 'fa-guide-subset.ttf');

// Right-to-left text drawn word by word, so punctuation lands where a Persian reader expects it:
// sentence punctuation sits at the LEFT end of its word, brackets and «» are mirrored, and
// Latin words/digits keep their own left-to-right order. `at` is the right edge (or left edge
// with align 'left'). Never wraps: callers keep every line short.
const OPEN = '«([', CLOSE = '»)].،؛؟:!؟"';
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '«': '»', '»': '«' };
function rtlTokens(text) {
  const out = [];
  text.split(' ').filter(Boolean).forEach((word, i) => {
    if (i) out.push({ t: ' ', space: true });
    let lead = '', trail = '', core = word;
    while (core && OPEN.includes(core[0])) { lead += core[0]; core = core.slice(1); }
    while (core && CLOSE.includes(core[core.length - 1])) { trail = core[core.length - 1] + trail; core = core.slice(0, -1); }
    // logical order: lead brackets, the word, trailing punctuation
    for (const c of lead) out.push({ t: MIRROR[c] || c });
    if (core) out.push({ t: core });
    for (const c of trail) out.push({ t: MIRROR[c] || c });
  });
  return out;
}
function rtlText(doc, text, at, y, { align = 'right' } = {}) {
  const toks = rtlTokens(text);
  const widths = toks.map((k) => doc.widthOfString(k.t));
  const total = widths.reduce((a, b) => a + b, 0);
  let x = align === 'right' ? at : at + total; // x = right edge of the next token
  toks.forEach((k, i) => {
    x -= widths[i];
    if (!k.space) doc.text(k.t, x, y, { lineBreak: false });
  });
  return total;
}

const toFaDigits = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

// What to print as the reference glyph of a key.
const MARK_FA = { 'ً': 'تنوین فتح', 'ٌ': 'تنوین ضم', 'ٍ': 'تنوین کسر', 'َ': 'فتحه', 'ُ': 'ضمه', 'ِ': 'کسره', 'ّ': 'تشدید', 'ْ': 'سکون', 'ٓ': 'مدّ' };
const ZWJ = '\u200D';
function guideGlyph(key) {
  const [ch, form] = fa.splitKey(key);
  if (fa.isSkel(ch)) { // dotless skeleton: let the guide font shape it with joiners
    return form === 'init' ? ch + ZWJ : form === 'medi' ? ZWJ + ch + ZWJ : form === 'fina' ? ZWJ + ch : ch;
  }
  if (MARK_FA[ch]) return 'ـ' + ch;
  const id = fa.glyphId(ch, form || 'isol');
  return id ? String.fromCodePoint(id.cp) : ch;
}

function generateFaTemplate(out, { charset = 'persian' } = {}) {
  const keys = fa.CHARSETS[charset];
  if (!keys) throw new Error(`Unknown Persian charset "${charset}". Available: ${Object.keys(fa.CHARSETS).join(', ')}`);
  const PER = perPage();
  const doc = new PDFDocument({ size: 'A4', margin: 0 });
  doc.registerFont('fa', FONT);
  const stream = fs.createWriteStream(out);
  doc.pipe(stream);
  const gridW = A4.w - 2 * S.margin;
  const gridH = A4.h - S.margin - (S.margin + S.header);
  const cw = gridW / S.cols, ch = gridH / S.rows;
  const pages = Math.ceil(keys.length / PER);

  for (let page = 0; page < pages; page++) {
    if (page) doc.addPage();
    doc.font('fa').fontSize(15).fillColor('#999');
    rtlText(doc, `دست‌خط من، صفحهٔ ${toFaDigits(page + 1)} از ${toFaDigits(pages)}`, S.margin + gridW, S.margin);
    // short, single-line instructions (formal-but-human, است not می‌باشد)
    const tips = [
      'با خودکار تیره و ضخیم بنویسید و هر شکل را فقط در خانهٔ خودش جا بدهید.',
      'حرف روی خط پایینِ توپر بنشیند و الف، رقم و حرف بزرگ لاتین به خط بالا برسند.',
      'کشیدگی اتصال را دقیقاً تا علامت کوچک کنار خانه ببرید، نه بیشتر.',
      'حروف «بی‌نقطه» را بدون نقطه بنویسید؛ نقطه‌ها جداگانه گرفته می‌شوند.',
      'از هر صفحه یک عکس مستقیم و روشن بگیرید.',
    ];
    doc.fontSize(8).fillColor('#aaa');
    tips.forEach((t, n) => rtlText(doc, t, S.margin + gridW, S.margin + 22 + n * 11));
    keys.slice(page * PER, (page + 1) * PER).forEach((key, i) => {
      const col = S.cols - 1 - (i % S.cols), row = Math.floor(i / S.cols);
      const x = S.margin + col * cw, y = S.margin + S.header + row * ch;
      const w = cw - 4, h = ch - 4;
      const base = y + h * S.baseLine, top = y + h * S.topLine;
      doc.rect(x, y, w, h).lineWidth(0.8).stroke(GREY);
      doc.moveTo(x, base).lineTo(x + w, base).lineWidth(0.8).stroke(GREY);
      doc.dash(2, { space: 3 });
      doc.moveTo(x, top).lineTo(x + w, top).lineWidth(0.5).stroke(GREY);
      if (fa.isLatinish(key)) { // Latin cell: top line = cap height, extra dashed x-height line
        const xl = base - (base - top) * 0.75;
        doc.moveTo(x, xl).lineTo(x + w, xl).lineWidth(0.5).stroke(GREY);
      }
      doc.undash();
      const [chr, form = 'isol'] = fa.splitKey(key);
      const j = fa.joinsOf(chr, form);
      // join ticks: connecting strokes must reach these, at the baseline
      for (const [side, on] of [['right', j.right], ['left', j.left]]) {
        if (!on) continue;
        const tx = side === 'right' ? x + w - S.joinInset : x + S.joinInset;
        doc.moveTo(tx, base - 7).lineTo(tx, base + 7).lineWidth(1.2).stroke(GREY);
      }
      if (fa.DOT_KEYS.includes(key)) {
        // grey sample dots: write YOUR 1 / 2 / 3 dots the way you always do, larger or smaller is fine
        const n = Number(key[4]), up = key.endsWith('up');
        const r = 2.2;
        const spots = n === 1 ? [[0, 0]] : n === 2 ? [[-5, 0], [5, 0]] : up ? [[0, -4], [-5, 3], [5, 3]] : [[0, 4], [-5, -3], [5, -3]];
        // where this sample goes: a grey letter body with the dots above or below it
        const bodyY = up ? base - 8 : base - 30;
        doc.moveTo(x + w / 2 - 30, bodyY).lineTo(x + w / 2 + 30, bodyY).lineWidth(1.4).stroke(GREY);
        const dy0 = up ? bodyY - 14 : bodyY + 14, dxc = x + w / 2;
        for (const [dx, dy] of spots) doc.circle(dxc + dx * 1.6, dy0 + dy * 1.6, r).fill(GREY);
        doc.font('fa').fontSize(7.5).fillColor(GREY);
        rtlText(doc, fa.DOT_FA[key], x + 4, y + 3, { align: 'left' });
      } else {
        doc.font('fa').fontSize(12).fillColor(GREY).text(guideGlyph(key), x + 4, y + 3, { width: w - 8, align: 'right', lineBreak: false });
        if (fa.isLetter(chr) || fa.LAM_ALEF[chr] || fa.isSkel(chr)) {
          doc.fontSize(7.5);
          rtlText(doc, fa.FORM_FA[form] + (fa.isSkel(chr) ? '، بی‌نقطه' : ''), x + 4, y + 3, { align: 'left' });
        } else if (MARK_FA[chr]) {
          doc.fontSize(7.5);
          rtlText(doc, MARK_FA[chr], x + 4, y + 3, { align: 'left' });
        } else if (chr === 'ء') {
          doc.fontSize(7.5);
          rtlText(doc, 'همزه', x + 4, y + 3, { align: 'left' });
        }
      }
    });
  }
  doc.end();
  // sidecar map: cell order, for humans and for the skill
  const map = ['Persian worksheet map (cells run right-to-left, top-to-bottom)'];
  keys.forEach((k, i) => map.push(`p${Math.floor(i / PER) + 1} #${(i % PER) + 1} = ${k}`));
  fs.writeFileSync(out.replace(/\.pdf$/i, '') + '-map.txt', map.join('\n') + '\n');
  return new Promise((resolve, reject) => { stream.on('finish', () => resolve(out)); stream.on('error', reject); });
}

module.exports = { generateFaTemplate };
