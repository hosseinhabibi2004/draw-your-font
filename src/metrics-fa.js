'use strict';
// Placement for Persian glyphs. Two modes:
//  - cell mode (printed worksheet): the printed baseline and alef line give
//    every glyph the SAME origin and scale, so joined letters meet on one
//    baseline. Nothing is inferred from the glyph's own bounding box.
//  - band mode (freeform fallback): scale each ink box into the proportions
//    measured from open-source Persian fonts (data/fa-metrics.json).
const svgpath = require('svgpath');
const { fixWinding } = require('./winding');
const fa = require('./persian');

const UPM = 1000;
const ALEF = 620; // alef height in font units (Vazirmatn/Shabnam: ~0.62-0.67 em)
const ASCENT = 900;
const DESCENT = -450;
const SB = Math.round(0.073 * ALEF); // side bearing at a non-joining edge (measured)
const OV = Math.round(0.028 * ALEF); // overlap at a joining edge so strokes fuse

const LATIN_CAP = Math.round(1.06 * ALEF); // measured: Latin caps/digits ≈ 1.06 alef in Vazirmatn/Shabnam/Sahel

function bandFor(ch, form) {
  if (fa.isLatinish(ch)) return require('./metrics').band(ch);
  if (fa.DOT_KEYS.includes(ch)) return [0, (ch === 'dot:3' ? 0.34 : 0.2) * ALEF];
  if (fa.MARKS.includes(ch) || ch === fa.MADDA) return [0, 0.22 * ALEF];
  const e = fa.expected(ch, form);
  if (e) return [e.yMin * ALEF, e.yMax * ALEF];
  if (/[۰-۹]/.test(ch)) return [0, 0.72 * ALEF];
  if ('،؛'.includes(ch)) return [-0.2 * ALEF, 0.2 * ALEF];
  if ('.:…٫'.includes(ch)) return [0, 0.15 * ALEF];
  if ('“”‘’'.includes(ch)) return [0.6 * ALEF, 1.05 * ALEF];
  if (ch === 'ـ') return [0, 0.1 * ALEF];
  return [0, ALEF];
}

/**
 * @param {string} d traced path in crop px (y down)
 * @param {{cropSize:{width:number,height:number}, frame?:{baselineRow:number, alefPx:number}}} blob
 * @param {{ch:string, form:string}} label
 * @returns {{d:string, advance:number, mode:'cell'|'band', ratio:{w:number,h:number}|null}}
 */
function placeFaGlyph(d, blob, pad, label, xk = 1) {
  const { ch, form } = label;
  const inkW = blob.cropSize.width - 2 * pad, inkH = blob.cropSize.height - 2 * pad;
  const j = fa.joinsOf(ch, form);
  const lsb = j.left ? -OV : SB;
  const rsb = j.right ? -OV : SB;
  let s, yShift, mode, xl = pad, xr = blob.cropSize.width - pad;
  if (blob.frame) {
    mode = 'cell';
    // Latin cells: the printed top line is the cap height
    s = (fa.isLatinish(ch) ? LATIN_CAP : ALEF) / blob.frame.alefPx;
    yShift = 0;
    // put the connecting stroke exactly on the baseline so every join meets
    const jy = blob.joinY;
    if (jy && !fa.isLatinish(ch)) {
      const ys = [];
      if (j.left && jy.l != null) ys.push(jy.l);
      if (j.right && jy.r != null) ys.push(jy.r);
      if (ys.length) {
        const off = ys.reduce((u, v) => u + v, 0) / ys.length - blob.frame.baselineRow;
        if (Math.abs(off) < 0.2 * blob.frame.alefPx) yShift = off * s;
      }
    }
    // joining edges sit where the baseline ink starts/ends; raised strokes may overhang
    const jx = blob.joinX;
    xl = jx && j.left ? jx.l : pad;
    xr = jx && j.right ? jx.r + 1 : blob.cropSize.width - pad;
    var tf = (p) => p.translate(-xl, -blob.frame.baselineRow).scale(s * xk, -s).translate(lsb, yShift);
  } else {
    mode = 'band';
    const [bot, top] = bandFor(ch, form);
    s = (top - bot) / inkH;
    var tf = (p) => p.translate(-pad, -pad).scale(s, -s).translate(lsb, top);
  }
  const placed = tf(svgpath(d)).round(1).toString();
  const e = fa.expected(ch, form);
  let ratio = null;
  if (e) {
    const ew = (e.xMax - e.xMin) * ALEF, eh = (e.yMax - e.yMin) * ALEF;
    ratio = { w: (inkW * s * xk) / ew, h: (inkH * s) / eh };
  }
  return { d: fixWinding(placed), advance: Math.round(lsb + (xr - xl) * s * xk + rsb), mode, ratio };
}

module.exports = { UPM, ALEF, LATIN_CAP, ASCENT, DESCENT, SB, OV, placeFaGlyph };
