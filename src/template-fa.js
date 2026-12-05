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
        doc.moveTo(tx, base - 4).lineTo(tx, base + 4).lineWidth(1).stroke(GREY);
      }
      if (fa.DOT_KEYS.includes(key)) {
        // grey sample dots: write YOUR 1 / 2 / 3 dots the way you always do, larger or smaller is fine
        // tiny hint only: a short grey stroke with the dots above or below it
        const n = Number(key[4]), up = key.endsWith('up'), r = 0.9;
        const spots = n === 1 ? [[0, 0]] : n === 2 ? [[-2.2, 0], [2.2, 0]] : up ? [[0, -1.7], [-2.2, 1.2], [2.2, 1.2]] : [[0, 1.7], [-2.2, -1.2], [2.2, -1.2]];
        const hx = x + w - 20, hy = y + 20;
        doc.moveTo(hx - 7, hy).lineTo(hx + 7, hy).lineWidth(0.8).stroke(GREY);
        for (const [dx, dy] of spots) doc.circle(hx + dx, hy + (up ? -6 : 6) + dy, r).fill(GREY);
        doc.font('fa').fontSize(6).fillColor(GREY);
        rtlText(doc, fa.DOT_FA[key], x + 3, y + 2.5, { align: 'left' });
      } else {
        doc.font('fa').fontSize(9).fillColor(GREY).text(guideGlyph(key), x + 3, y + 2, { width: w - 6, align: 'right', lineBreak: false });
        if (fa.isLetter(chr) || fa.LAM_ALEF[chr] || fa.isSkel(chr)) {
          doc.fontSize(6);
          rtlText(doc, fa.FORM_FA[form] + (fa.isSkel(chr) ? '، بی‌نقطه' : ''), x + 3, y + 2.5, { align: 'left' });
        } else if (MARK_FA[chr]) {
          doc.fontSize(6);
          rtlText(doc, MARK_FA[chr], x + 3, y + 2.5, { align: 'left' });
        } else if (chr === 'ء') {
          doc.fontSize(6);
          rtlText(doc, 'همزه', x + 3, y + 2.5, { align: 'left' });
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


// ---- Word sheet: whole words written naturally, used to check/calibrate the font -------------
const WORDS_FA = [
  'سلام', 'پنجشنبه', 'بیمه', 'خودت', 'باش', 'کتاب', 'گرم', 'دانشگاه', 'شکلات', 'بعضی',
  'وقتها', 'گمان', 'نمی‌کنی', 'خوب', 'می‌شود', 'تولدت', 'مبارک', 'پاییز', 'آدم', 'چای',
  'ماهی', 'خرداد', 'عشق', 'صبح', 'تهران', 'زندگی', 'همیشه', 'دوستت', 'دارم', 'ممنون',
  'مهربان', 'خانه', 'شیرین', 'ژاله', 'فردا', 'طلوع', 'غروب', 'قلم',
];
const WORDS_EN = ['Hello', 'World', 'quick', 'brown', 'fox', 'jumps'];
const WORDS_MIX = ['۱۴۰۵', '2026', 'سال ۱۴۰۵', 'Hello دنیا'];

const WORD_ITEMS = [...WORDS_FA, ...WORDS_MIX, ...WORDS_EN];
function generateFaWordsTemplate(out) {
  const items = WORD_ITEMS;
  const ROWS = 12, COLS = 2, PERP = ROWS * COLS, M = 40, HEAD = 84, W = A4.w - 2 * M, CW = W / COLS, RH = (A4.h - 2 * M - HEAD) / ROWS;
  const doc = new PDFDocument({ size: 'A4', margin: 0 });
  doc.registerFont('fa', FONT);
  const stream = fs.createWriteStream(out);
  doc.pipe(stream);
  const pages = Math.ceil(items.length / PERP);
  for (let page = 0; page < pages; page++) {
    if (page) doc.addPage();
    doc.font('fa').fontSize(15).fillColor('#999');
    rtlText(doc, `کلمه‌های من، صفحهٔ ${toFaDigits(page + 1)} از ${toFaDigits(pages)}`, M + W, M);
    const tips = [
      'هر کلمه را همان‌طور که همیشه می‌نویسید، پیوسته و با نقطه‌ها، در ردیف خودش بنویسید.',
      'با خودکار یا مداد معمولی و در اندازهٔ همیشگی بنویسید؛ نیازی به زیبانویسی نیست.',
      'خط پایین، خط نوشتن است؛ الف و لام تقریباً تا خط بالا برسند.',
      'از هر صفحه یک عکس مستقیم و روشن بگیرید.',
    ];
    doc.fontSize(8).fillColor('#aaa');
    tips.forEach((t, n) => rtlText(doc, t, M + W, M + 22 + n * 11));
    items.slice(page * PERP, (page + 1) * PERP).forEach((word, i) => {
      const col = COLS - 1 - (i % COLS), row = Math.floor(i / COLS);
      const x = M + col * CW, w = CW - 4, y = M + HEAD + row * RH, h = RH - 4, base = y + h * 0.66, top = y + h * 0.26;
      doc.rect(x, y, w, h).lineWidth(0.8).stroke(GREY);
      doc.moveTo(x, base).lineTo(x + w, base).lineWidth(0.8).stroke(GREY);
      doc.dash(2, { space: 3 });
      doc.moveTo(x, top).lineTo(x + w, top).lineWidth(0.5).stroke(GREY);
      doc.undash();
      doc.font('fa').fontSize(8).fillColor(GREY);
      if (/^[A-Za-z]/.test(word)) doc.text(word, x + w - 4 - doc.widthOfString(word), y + 3, { lineBreak: false });
      else rtlText(doc, word, x + w - 4, y + 3);
    });
  }
  doc.end();
  const map = ['Persian word sheet map (one word per row, top to bottom)'];
  items.forEach((w, i) => map.push(`p${Math.floor(i / PERP) + 1} #${(i % PERP) + 1} = ${w}`));
  fs.writeFileSync(out.replace(/\.pdf$/i, '') + '-map.txt', map.join('\n') + '\n');
  return new Promise((resolve, reject) => { stream.on('finish', () => resolve(out)); stream.on('error', reject); });
}

module.exports = { generateFaTemplate, generateFaWordsTemplate, WORD_ITEMS };
