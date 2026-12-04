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
    doc.font('fa').fontSize(15).fillColor('#999')
      .text(`دست‌خط من - صفحه ${toFaDigits(page + 1)} از ${toFaDigits(pages)}`, S.margin, S.margin, { width: gridW, align: 'right', features: ['rlig'] });
    // pdfkit has no bidi: keep every instruction to one short, non-wrapping line
    const tips = [
      'با خودکار تیره و ضخیم بنویسید؛ هر شکل در خانهٔ خودش.',
      'حرف روی خط پایینِ توپر بنشیند و الف (و رقم و حرف بزرگ لاتین) به خط بالا برسد.',
      'کشیدگی اتصال را دقیقاً تا علامت کوچک کنار خانه ببرید.',
      'حروف «بی‌نقطه» را بدون نقطه بنویسید؛ نقطه‌ها جداگانه گرفته می‌شوند.',
      'از هر صفحه یک عکس مستقیم و روشن بگیرید.',
    ];
    doc.fontSize(8).fillColor('#aaa');
    tips.forEach((t, n) => doc.text(t, S.margin, S.margin + 22 + n * 9.5, { width: gridW, align: 'right', lineBreak: false }));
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
        const r = 2.2, cxm = x + w - 24, cym = y + 12;
        const spots = n === 1 ? [[0, 0]] : n === 2 ? [[-5, 0], [5, 0]] : up ? [[0, -4], [-5, 3], [5, 3]] : [[0, 4], [-5, -3], [5, -3]];
        // where this sample goes: a grey letter body with the dots above or below it
        const bodyY = up ? base - 14 : base - 40;
        doc.moveTo(x + w / 2 - 30, bodyY).lineTo(x + w / 2 + 30, bodyY).lineWidth(1.4).stroke(GREY);
        const dy0 = up ? bodyY - 16 : bodyY + 16, dxc = x + w / 2;
        for (const [dx, dy] of spots) doc.circle(dxc + dx * 1.6, dy0 + dy * 1.6, r).fill(GREY);
        for (const [dx, dy] of spots) doc.circle(cxm + dx, cym + dy, r).fill(GREY);
        doc.font('fa').fontSize(7.5).fillColor(GREY).text(fa.DOT_FA[key], x + 4, y + 3, { width: w - 8, align: 'left', lineBreak: false });
      } else {
        doc.font('fa').fontSize(12).fillColor(GREY).text(guideGlyph(key), x + 4, y + 3, { width: w - 8, align: 'right', lineBreak: false });
        if (fa.isLetter(chr) || fa.LAM_ALEF[chr] || fa.isSkel(chr)) {
          doc.fontSize(7.5).text(fa.FORM_FA[form], x + 4, y + 3, { width: w - 8, align: 'left', lineBreak: false });
          if (fa.isSkel(chr)) doc.text('بی‌نقطه', x + 36, y + 3, { width: 60, align: 'left', lineBreak: false });
        } else if (MARK_FA[chr]) {
          doc.fontSize(7.5).text(MARK_FA[chr], x + 4, y + 3, { width: w - 8, align: 'left', lineBreak: false });
        } else if (chr === 'ء') {
          doc.fontSize(7.5).text('همزه', x + 4, y + 3, { width: w - 8, align: 'left', lineBreak: false });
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
