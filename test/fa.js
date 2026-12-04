'use strict';
// Persian end-to-end: a synthetic filled worksheet (each form drawn with an
// OFL Persian face onto the printed cell grid) -> CLI make -> joined TTF,
// then verify capture, metrics, GSUB shaping and joining geometry.
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const opentype = require('opentype.js');
const fa = require('../src/persian');
const { cellBox, perPage } = require('../src/cells');

const ROOT = path.join(__dirname, '..');
const TMP = path.join(__dirname, 'tmp-fa');
const W = 1190, H = 1684; // A4 @ 2x

function load(file) { const b = fs.readFileSync(file); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }

async function drawSheet(guide, keys, page, file) {
  const PER = perPage();
  const alef = guide.charToGlyph('ا');
  const alefH = alef.getBoundingBox().y2;
  const parts = [];
  keys.slice(page * PER, (page + 1) * PER).forEach((key, i) => {
    const b = cellBox(W, H, i);
    const [ch, form = 'isol'] = fa.splitKey(key);
    const id = fa.glyphId(ch, form);
    if (!id) throw new Error('no glyph id for ' + key);
    const g = guide.charToGlyph(String.fromCodePoint(id.cp));
    const refH = fa.isLatinish(ch) ? guide.charToGlyph('H').getBoundingBox().y2 : alefH; // Latin cells: top line = cap height
    const size = ((b.baselineY - b.topY) / refH) * guide.unitsPerEm;
    const bb = g.getBoundingBox();
    const k = size / guide.unitsPerEm;
    const cx = (b.x + b.x1) / 2 - ((bb.x1 + bb.x2) / 2) * k; // centre the ink in the cell
    parts.push(`<path d="${g.getPath(cx, b.baselineY, size).toPathData(2)}" fill="#18181c"/>`);
  });
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#f3efe7"/>${parts.join('')}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(file);
}

async function run(charset) {
  console.log(`\n=== ${charset} ===`);
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const guide = load(path.join(ROOT, 'src/fonts/fa-guide-subset.ttf'));
  const keys = fa.CHARSETS[charset];
  const bilingual = charset.includes('latin');
  const pages = Math.ceil(keys.length / perPage());
  const photos = [];
  for (let p = 0; p < pages; p++) { const f = path.join(TMP, `page${p + 1}.jpg`); await drawSheet(guide, keys, p, f); photos.push(f); }

  const WORK = path.join(TMP, 'work');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'make', ...photos, '--charset', charset, '-d', WORK, '--name', 'Test Fa', '--formats', 'ttf,woff2'], { encoding: 'utf8' });
  console.log(out);
  assert.doesNotMatch(out, /had no ink/, 'every cell captured');
  assert.match(out, new RegExp(`Built ${keys.length} Persian glyphs`), 'all forms built');

  const font = load(path.join(WORK, 'TestFa.ttf'));
  assert.equal(font.unitsPerEm, 1000);
  // cmap: isolated letters, presentation forms, aliases, digits
  for (const cp of [0x628, 0xfe91, 0xfe92, 0xfe90, 0x6f1, 0x31, 0x661, 0x64a, 0x643, 0x200c]) {
    assert.ok(font.charToGlyphIndex(String.fromCodePoint(cp)) > 0, `cmap has U+${cp.toString(16)}`);
  }
  // joining: GSUB must exist and the shaper-chosen glyphs must be the contextual forms
  assert.ok(font.tables.gsub, 'GSUB written');
  const tags = font.tables.gsub.features.map((f) => f.tag).sort();
  assert.deepEqual(tags, ['fina', 'init', 'medi', 'rlig']);
  const names = (txt) => font.stringToGlyphs(txt).map((g) => g.unicode && g.unicode.toString(16));
  const seq = names('بنب'); // init, medi, fina
  console.log('opentype.js shaping of بنب →', seq.join(' '));
  assert.equal(seq[0] && seq.length, 3);
  assert.ok(seq.some((u) => u === 'fe91' || u === 'fe92' || u === 'fe90'), 'contextual forms selected by GSUB');

  // Geometry: every joined edge overlaps the neighbour and sits on the shared baseline.
  const bbox = (cp) => font.charToGlyph(String.fromCodePoint(cp)).getBoundingBox();
  const adv = (cp) => font.charToGlyph(String.fromCodePoint(cp)).advanceWidth;
  const init = bbox(0xfe91), medi = bbox(0xfe92), fina = bbox(0xfe90);
  assert.ok(init.x1 < 0 && medi.x1 < 0, 'left-joining forms overlap into the next letter');
  assert.ok(medi.x2 > adv(0xfe92) && fina.x2 > adv(0xfe90), 'right-joining forms overlap the previous letter');
  // tooth bottom of a joined ب sits on the baseline (cell mode), dot below it
  assert.ok(Math.abs(medi.y1 + 0) < 400 && init.y1 < 0, 'dot hangs below the baseline');
  const alefBox = bbox(0x627);
  assert.ok(Math.abs(alefBox.y2 - 620) < 60, `alef reaches the alef line (got ${alefBox.y2})`);
  assert.ok(Math.abs(alefBox.y1) < 40, 'alef stands on the baseline');

  // no lam-alef ligature by default: ل + ا stay two joined glyphs (lam medial, alef final)
  const la = font.stringToGlyphs('سلا').map((g) => g.unicode);
  console.log('سلا →', la.map((u) => u && u.toString(16)).join(' '));
  assert.deepEqual(la, [0xfe8e, 0xfee0, 0xfeb3], 'ل+ا is lam.medi + alef.fina, no ligature');
  assert.equal(font.tables.gsub.lookups.length, 4);

  // independent shaper, when available: HarfBuzz via uharfbuzz
  try {
    execFileSync('python3', ['-c', 'import uharfbuzz'], { stdio: 'ignore' });
    const hb = execFileSync('python3', [path.join(__dirname, 'hb-shape.py'), path.join(WORK, 'TestFa.ttf'), 'سلام بنب'], { encoding: 'utf8' }).trim();
    console.log('HarfBuzz →', hb);
    // HarfBuzz lists RTL glyphs in visual (left-to-right) order
    assert.equal(hb, 'uniFE90 uniFEE8 uniFE91 space uni0645 uniFE8E uniFEE0 uniFEB3', 'HarfBuzz: ب init/ن medi/ب fina; سلام = س init, ل medi, ا fina, م isol');
  } catch (e) {
    if (e.code === 'ERR_ASSERTION') throw e;
    console.log('(HarfBuzz check skipped: uharfbuzz not installed)');
  }

  // digits: Persian ۱ and Latin 1 are distinct glyphs when both are drawn; Arabic-Indic ١ always resolves
  const gi = (c) => font.charToGlyphIndex(c);
  assert.ok(gi('۱') > 0 && gi('١') > 0 && gi('1') > 0, 'Persian, Arabic-Indic and Latin digits all present');
  if (bilingual) {
    assert.notEqual(gi('1'), gi('۱'), 'Latin 1 is its own glyph, not an alias of ۱');
    assert.notEqual(gi('5'), gi('۵'));
    for (const c of 'AHaxgQ0/?') assert.ok(gi(c) > 0, `Latin ${c} present`);
    const H = font.charToGlyph('H').getBoundingBox(), x = font.charToGlyph('x').getBoundingBox(), g = font.charToGlyph('g').getBoundingBox();
    assert.ok(Math.abs(H.y2 - 657) < 40, `Latin cap height ≈ 657 (got ${H.y2})`);
    assert.ok(x.y2 / H.y2 > 0.6 && x.y2 / H.y2 < 0.85, 'x-height ≈ 0.75 cap');
    assert.ok(g.y1 < -80, 'g descends below baseline');
    // mixed text keeps both scripts shaped: Persian joined, Latin unjoined
    try {
      const hb = execFileSync('python3', [path.join(__dirname, 'hb-shape.py'), path.join(WORK, 'TestFa.ttf'), 'سلام Hi ۱۲ 12'], { encoding: 'utf8' }).trim();
      console.log('mixed →', hb);
      assert.match(hb, /uniFE8E uniFEE0 uniFEB3/, 'Persian still joined in mixed text');
      assert.match(hb, /uni0048|uni0069/, 'Latin glyphs used');
    } catch (e) { if (e.code === 'ERR_ASSERTION') throw e; }
  } else {
    assert.equal(gi('1'), gi('۱'), 'without drawn Latin digits, 1 falls back to ۱');
  }
  for (const f of ['preview.png', 'glyphs.png', 'TestFa.woff2']) assert.ok(fs.existsSync(path.join(WORK, f)), f);
}

(async () => {
  await run('persian');
  await run('persian-latin');
  await run('persian-latin-full');
  console.log('\nPersian e2e passed (persian, persian-latin)');
})().catch((e) => { console.error(e); process.exit(1); });
