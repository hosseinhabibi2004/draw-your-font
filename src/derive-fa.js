'use strict';
// Compose everything the writer did not draw, from what they did draw:
//  - dotted letters  = dotless skeleton + the writer's own 1/2/3-dot sample
//  - آ أ إ ؤ ئ ۀ     = skeleton + the writer's ء / madda
//  - ، ؛ ؟ …          = turned/mirrored Latin , ; ? and repeated .
//  - vowel marks      = the writer's single mark glyph, anchored by GPOS (see gpos-fa.js)
// Positions come from measurements of open-source Persian fonts
// (data/fa-attach.json); sizes come from the writer's own ink.
const svgpath = require('svgpath');
const { fixWinding } = require('./winding');
const fa = require('./persian');
const { ALEF } = require('./metrics-fa');
const ATT = require('./data/fa-attach.json');

/** Bounding box of a path (curves sampled). */
function bounds(d) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  svgpath(d).abs().unarc().unshort().iterate((seg, i, x, y) => {
    const c = seg[0];
    if (c === 'M' || c === 'L') add(seg[1], seg[2]);
    else if (c === 'H') add(seg[1], y);
    else if (c === 'V') add(x, seg[1]);
    else if (c === 'C') {
      for (let t = 0; t <= 1.0001; t += 0.1) {
        const u = 1 - t;
        add(u * u * u * x + 3 * u * u * t * seg[1] + 3 * u * t * t * seg[3] + t * t * t * seg[5],
            u * u * u * y + 3 * u * u * t * seg[2] + 3 * u * t * t * seg[4] + t * t * t * seg[6]);
      }
    } else if (c === 'Q') {
      for (let t = 0; t <= 1.0001; t += 0.1) {
        const u = 1 - t;
        add(u * u * x + 2 * u * t * seg[1] + t * t * seg[3], u * u * y + 2 * u * t * seg[2] + t * t * seg[4]);
      }
    }
  });
  if (x0 === Infinity) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

const move = (d, dx, dy) => svgpath(d).translate(dx, dy).round(1).toString();
const scaleAbout = (d, s, cx, cy) => svgpath(d).translate(-cx, -cy).scale(s, s).translate(cx, cy).round(1).toString();
const centreAt = (d, x, y) => { const b = bounds(d); return move(d, x - b.cx, y - b.cy); };

/**
 * The writer's n-dot sample for this side. Order of preference: the sample for
 * this side; a bare dot:N; the other side's sample (turned 180° for 3 dots, so
 * ^ becomes v); finally built from the 1-dot sample using the measured arrangement.
 */
function dotGroup(drawn, n, dir, pts) {
  const other = dir === 'up' ? 'down' : 'up';
  const own = drawn.get(`dot:${n}:${dir}`) || drawn.get(`dot:${n}`);
  if (own) return own.d;
  const opp = drawn.get(`dot:${n}:${other}`);
  if (opp) {
    if (n !== 3) return opp.d;
    const b = bounds(opp.d);
    return svgpath(opp.d).rotate(180, b.cx, b.cy).round(1).toString();
  }
  const one = drawn.get(`dot:1:${dir}`) || drawn.get('dot:1') || drawn.get(`dot:1:${other}`);
  if (!one) return null;
  return pts.map(([dx, dy]) => move(centreAt(one.d, 0, 0), dx * ALEF, dy * ALEF)).join(' ');
}

/**
 * @param {Map<string,{d:string,advance:number}>} drawn placed glyphs by key
 * @returns {{glyphs:Array, notes:string[]}} derived glyph entries {ch,form,key,d,advance,derived:true}
 */
function derive(drawn) {
  const out = [];
  const notes = [];
  const has = (k) => drawn.has(k);
  const hamza = drawn.get('ء/isol');
  const madda = drawn.get('ٓ');
  const hamzaScale = ATT['أ/isol'] && ATT._hamza_letter ? ATT['أ/isol'].h / ATT._hamza_letter[1] : 0.64;

  for (const [ch, forms, skelOf, kind, nDots] of fa.DERIVED) {
    for (const form of forms) {
      const key = `${ch}/${form}`;
      if (has(key)) continue; // the writer drew it themselves: theirs wins
      const skel = drawn.get(skelOf(form));
      if (!skel) continue;
      const body = bounds(skel.d);
      if (!body) continue;
      const m = ATT[key] || ATT[`${ch}/isol`];
      let extra = null, cx, cy;
      if (kind === 'dot') {
        const n = (m && Math.round(m.n)) || nDots;
        const side = m.fy > 1 ? 'above' : m.fy < 0 ? 'below' : 'inside';
        extra = dotGroup(drawn, n, side === 'above' ? 'up' : 'down', (m && m.pts) || [[0, 0]]);
        if (!extra) { notes.push(`${key}: needs a dot sample`); continue; }
        cx = body.x0 + m.fx * body.w;
        cy = side === 'above' ? body.y1 + m.dyTop * ALEF : side === 'below' ? body.y0 + m.dyBot * ALEF : body.y0 + m.fy * body.h;
        extra = centreAt(extra, cx, cy);
      } else if (kind === 'hamza') {
        if (!hamza) { notes.push(`${key}: needs the hamza (ء)`); continue; }
        const hb = bounds(hamza.d);
        const small = scaleAbout(hamza.d, hamzaScale, hb.cx, hb.cy);
        cx = body.x0 + m.fx * body.w;
        cy = m.fy > 1 ? body.y1 + m.dyTop * ALEF : m.fy < 0 ? body.y0 + m.dyBot * ALEF : body.y0 + m.fy * body.h;
        extra = centreAt(small, cx, cy);
      } else { // madda over alef: centred, resting just above the stem (measured gap 0.06 alef)
        if (!madda) { notes.push(`${key}: needs the madda (ٓ)`); continue; }
        const mb = bounds(madda.d);
        extra = move(madda.d, body.cx - mb.cx, body.y1 + 0.06 * ALEF - mb.y0);
      }
      out.push({ ch, form, key, d: fixWinding(`${skel.d} ${extra}`), advance: skel.advance, derived: true });
    }
  }

  // punctuation turned from Latin: ، = , rotated; ؛ = ; rotated; ؟ = ? mirrored; … = three dots
  const turn = (target, srcKey, how) => {
    if (has(target) || !drawn.get(srcKey)) return;
    const src = drawn.get(srcKey), b = bounds(src.d);
    const t = how === 'rot' ? svgpath(src.d).rotate(180, b.cx, b.cy) : svgpath(src.d).translate(-b.cx, 0).scale(-1, 1).translate(b.cx, 0);
    const d = t.round(1).toString();
    const nb = bounds(d);
    out.push({ ch: target, form: 'isol', key: target, d: fixWinding(move(d, 0, -nb.y0)), advance: src.advance, derived: true });
  };
  turn('،', ',', 'rot'); turn('؛', ';', 'rot'); turn('؟', '?', 'mirror');
  const dot = drawn.get('.');
  if (dot && !has('…')) {
    const b = bounds(dot.d), step = dot.advance;
    out.push({ ch: '…', form: 'isol', key: '…', d: fixWinding([0, 1, 2].map((i) => move(dot.d, i * step, 0)).join(' ')), advance: step * 3, derived: true });
  }
  return { glyphs: out, notes };
}

/**
 * Mark glyphs normalised so GPOS can attach them: above-marks have their
 * bottom-centre at the origin, below-marks their top-centre. Zero advance.
 * Also builds shadda+vowel stacks (ccmp ligatures).
 */
function markGlyphs(drawn) {
  const marks = [];
  const norm = (d, above) => { const b = bounds(d); return move(d, -b.cx, above ? -b.y0 : -b.y1); };
  const mk = (ch, d, above, extra = {}) => marks.push({ ch, cp: ch.codePointAt(0), d: fixWinding(norm(d, above)), advance: 0, above, ...extra });
  for (const ch of [...fa.MARKS, fa.MADDA]) {
    const g = drawn.get(ch);
    if (g) mk(ch, g.d, !fa.BELOW_MARKS.includes(ch));
  }
  const hamza = drawn.get('ء/isol');
  if (hamza) {
    const hb = bounds(hamza.d);
    const s = ATT['أ/isol'] && ATT._hamza_letter ? ATT['أ/isol'].h / ATT._hamza_letter[1] : 0.64;
    const small = scaleAbout(hamza.d, s, hb.cx, hb.cy);
    mk('ٔ', small, true); mk('ٕ', small, false);
  }
  // shadda + vowel stacked above it
  const shadda = marks.find((m) => m.ch === 'ّ');
  const stacks = [];
  if (shadda) {
    const sb = bounds(shadda.d);
    let pua = 0xe000;
    for (const v of 'ًٌَُ') {
      const vm = marks.find((m) => m.ch === v);
      if (!vm) continue;
      const vb = bounds(vm.d);
      const d = `${shadda.d} ${move(vm.d, 0, sb.y1 + 0.05 * ALEF - vb.y0)}`;
      stacks.push({ ch: String.fromCodePoint(pua), cp: pua++, d: fixWinding(d), advance: 0, above: true, stack: ['ّ', v] });
    }
  }
  return { marks, stacks };
}

module.exports = { derive, markGlyphs, bounds };
