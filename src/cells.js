'use strict';
// Cell-addressed capture for printed worksheets (used by the Persian flow).
// The sheet says where every character lives, so nothing is recognised or
// guessed, and - crucially for a joining script - the printed baseline gives
// every glyph the same vertical origin and scale, so letters meet cleanly.
//
// Assumes the photo is a straight-on shot of the whole A4 page.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const A4 = { w: 595.28, h: 841.89 };
// Cell-internal guide lines as fractions of cell height (shared with the template).
const SHEET_FA = {
  margin: 40, header: 84, cols: 6, rows: 10, pad: 8, rtl: true,
  topLine: 0.20, // alef height line
  baseLine: 0.59, // writing baseline (alef = 0.39 of the cell height = 25 pt = 9 mm: ordinary handwriting)
  joinInset: 7, // pt: connecting strokes end at this inset from the cell edge
};

function cellBox(width, height, index, sheet = SHEET_FA) {
  const sx = width / A4.w, sy = height / A4.h;
  const gridW = A4.w - 2 * sheet.margin;
  const gridH = A4.h - sheet.margin - (sheet.margin + sheet.header);
  const cw = gridW / sheet.cols, ch = gridH / sheet.rows;
  const k = index % sheet.cols;
  const col = sheet.rtl ? sheet.cols - 1 - k : k;
  const row = Math.floor(index / sheet.cols);
  const x = sheet.margin + col * cw, y = sheet.margin + sheet.header + row * ch;
  return {
    x: Math.round(x * sx), y: Math.round(y * sy),
    x1: Math.round((x + cw - 4) * sx), y1: Math.round((y + ch - 4) * sy),
    baselineY: Math.round((y + (ch - 4) * sheet.baseLine) * sy),
    topY: Math.round((y + (ch - 4) * sheet.topLine) * sy),
  };
}

const perPage = (sheet = SHEET_FA) => sheet.cols * sheet.rows;

/**
 * @param {string[]} photos one per printed page, in order
 * @param {Array<{label:string,name:string}>} items one per cell, in sheet order
 */
async function captureCells(photos, dir, items, { delta, cap, sheet = SHEET_FA } = {}) {
  const { binarize } = require('./capture');
  const PER = perPage(sheet);
  const pages = Math.ceil(items.length / PER);
  if (photos.length < pages) throw new Error(`This sheet needs ${pages} page photo(s); received ${photos.length}.`);
  fs.mkdirSync(path.join(dir, 'crops'), { recursive: true });
  const blobs = [], labels = {}, clipped = [], empty = [];
  let id = 0;
  for (let page = 0; page < pages; page++) {
    const { ink, width, height, gray } = await binarize(photos[page], { delta, cap });
    for (let i = 0; i < PER && page * PER + i < items.length; i++) {
      const item = items[page * PER + i];
      const box = cellBox(width, height, i, sheet);
      let x0 = box.x1, y0 = box.y1, x1 = box.x, y1 = box.y;
      for (let y = box.y; y < box.y1; y++) for (let x = box.x; x < box.x1; x++) {
        if (!ink[y * width + x]) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < x0 || y1 < y0) { empty.push({ name: item.name, page: page + 1 }); continue; }
      const EDGE = 2, sides = [];
      if (y0 <= box.y + EDGE) sides.push('top');
      if (y1 >= box.y1 - 1 - EDGE) sides.push('bottom');
      if (x0 <= box.x + EDGE) sides.push('left');
      if (x1 >= box.x1 - 1 - EDGE) sides.push('right');
      if (sides.length) clipped.push({ name: item.name, page: page + 1, sides });

      const w = x1 - x0 + 1, h = y1 - y0 + 1, pad = sheet.pad;
      const cw = w + 2 * pad, chh = h + 2 * pad;
      const pixels = Buffer.alloc(cw * chh, 255);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (ink[(y0 + y) * width + x0 + x]) pixels[(y + pad) * cw + x + pad] = 0;
      }
      const crop = path.join('crops', `${id}.png`);
      await sharp(pixels, { raw: { width: cw, height: chh, channels: 1 } }).png().toFile(path.join(dir, crop));
      blobs.push({
        id, photo: photos[page], row: Math.floor(i / sheet.cols), box: { x0, y0, x1, y1 }, crop,
        cropSize: { width: cw, height: chh },
        // where the printed baseline / alef line fall inside this crop (px, y down)
        frame: { baselineRow: box.baselineY - y0 + pad, alefPx: box.baselineY - box.topY },
      });
      labels[id] = item.label;
      id++;
    }
  }
  if (empty.length) {
    console.warn(`  ! ${empty.length} cell(s) had no ink and were skipped: ${empty.map((e) => e.name).join(' ')}`);
  }
  if (clipped.length) {
    console.warn(`  ! ${clipped.length} cell(s) run past their edge and were cut off:`);
    for (const c of clipped) console.warn(`      ${c.name} (page ${c.page}, ${c.sides.join(' and ')})`);
    console.warn('    Connecting strokes should stop at the small tick marks, not the box edge. Rewrite, re-shoot, rebuild.');
  }
  return { mode: 'cells-fa', pad: sheet.pad, photos: photos.slice(0, pages), blobs, labels, clipped, empty };
}

module.exports = { SHEET_FA, A4, cellBox, perPage, captureCells };
