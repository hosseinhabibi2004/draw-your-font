'use strict';
// Persian font assembly: glyph outlines -> TTF, then a GSUB table
// (init / medi / fina / rlig) so any app joins the letters correctly.
const svg2ttf = require('svg2ttf');
const opentype = require('opentype.js');
const fa = require('./persian');
const { UPM, ASCENT, DESCENT, ALEF } = require('./metrics-fa');

const hex = (cp) => '&#x' + cp.toString(16).toUpperCase() + ';';
const escAttr = (s) => s.replace(/[&<>"']/g, (c) => hex(c.codePointAt(0)));

/** Expand drawn glyphs with aliases (Arabic yeh/kaf, Latin & Arabic-Indic digits). */
function withAliases(glyphs, { digitAliases = true } = {}) {
  const out = [...glyphs];
  const drawn = new Set(glyphs.map((g) => g.key));
  for (const g of glyphs) {
    for (const [alias, base] of Object.entries(fa.ALIASES)) {
      if (g.ch === base) out.push({ ...g, ch: alias, key: `${alias}/${g.form}`, alias: true });
    }
    if (digitAliases && fa.DIGITS.includes(g.ch)) {
      const n = fa.DIGITS.indexOf(g.ch);
      if (!drawn.has(String(n))) out.push({ ...g, ch: String(n), key: String(n), alias: true });
      out.push({ ...g, ch: String.fromCodePoint(0x660 + n), key: String.fromCodePoint(0x660 + n), alias: true });
    }
  }
  return out;
}

function buildFaTTF(name, glyphs, { wordSpace = 260 } = {}) {
  const id = name.replace(/[^A-Za-z0-9_-]+/g, '') || 'DrawYourFont';
  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg"><defs>`,
    `<font id="${id}" horiz-adv-x="${wordSpace}">`,
    `<font-face font-family="${escAttr(name)}" units-per-em="${UPM}" ascent="${ASCENT}" descent="${DESCENT}" x-height="${Math.round(ALEF * 0.5)}" cap-height="${ALEF}"/>`,
    `<missing-glyph horiz-adv-x="500"/>`,
    `<glyph glyph-name="space" unicode="${hex(32)}" horiz-adv-x="${wordSpace}" d=""/>`,
    `<glyph glyph-name="uni200C" unicode="${hex(0x200c)}" horiz-adv-x="0" d=""/>`,
    `<glyph glyph-name="uni200D" unicode="${hex(0x200d)}" horiz-adv-x="0" d=""/>`,
  ];
  const used = new Set([32, 0x200c, 0x200d]);
  const cpOf = [];
  for (const g of glyphs) {
    const gid = fa.glyphId(g.ch, g.form);
    if (!gid || used.has(gid.cp)) continue;
    used.add(gid.cp);
    cpOf.push({ ...g, cp: gid.cp, gname: gid.name });
    parts.push(`<glyph glyph-name="${gid.name}" unicode="${hex(gid.cp)}" horiz-adv-x="${g.advance}" d="${g.d}"/>`);
  }
  parts.push(`</font></defs></svg>`);
  const ttf = Buffer.from(svg2ttf(parts.join('\n'), { description: 'Made with draw-your-font (Persian)', url: 'https://github.com/danilo-znamerovszkij/draw-your-font' }).buffer);
  return { ttf: addGsub(ttf, cpOf), placed: cpOf };
}

function addGsub(ttf, placed) {
  const font = opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
  const have = new Set(placed.map((g) => g.key));
  const plan = fa.gsubPlan(have);
  const gid = (gname) => font.charToGlyphIndex(String.fromCodePoint(parseInt(gname.slice(3), 16)));
  const single = (pairs) => {
    const sorted = pairs.map(([a, b]) => [gid(a), gid(b)]).filter(([a, b]) => a > 0 && b > 0).sort((x, y) => x[0] - y[0]);
    return { lookupType: 1, lookupFlag: 0, subtables: [{ substFormat: 2, coverage: { format: 1, glyphs: sorted.map((p) => p[0]) }, substitute: sorted.map((p) => p[1]) }] };
  };
  const lookups = [single(plan.init), single(plan.medi), single(plan.fina)];
  // ligatures grouped by first component
  const byFirst = new Map();
  for (const [[a, b], to] of plan.ligas) {
    const first = gid(a);
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push({ ligGlyph: gid(to), components: [gid(b)] });
  }
  const firsts = [...byFirst.keys()].sort((x, y) => x - y);
  lookups.push({ lookupType: 4, lookupFlag: 0, subtables: [{ substFormat: 1, coverage: { format: 1, glyphs: firsts }, ligatureSets: firsts.map((f) => byFirst.get(f)) }] });
  const features = [
    { tag: 'fina', feature: { params: 0, lookupListIndexes: [2] } },
    { tag: 'init', feature: { params: 0, lookupListIndexes: [0] } },
    { tag: 'medi', feature: { params: 0, lookupListIndexes: [1] } },
    { tag: 'rlig', feature: { params: 0, lookupListIndexes: [3] } },
  ];
  const langSys = { reserved: 0, reqFeatureIndex: 0xffff, featureIndexes: [0, 1, 2, 3] };
  font.tables.gsub = {
    version: 1,
    scripts: [
      { tag: 'DFLT', script: { defaultLangSys: langSys, langSysRecords: [] } },
      { tag: 'arab', script: { defaultLangSys: langSys, langSysRecords: [] } },
    ],
    features,
    lookups,
  };
  return Buffer.from(font.toArrayBuffer());
}

module.exports = { buildFaTTF, withAliases };
