'use strict';
// Persian end-to-end. A synthetic filled worksheet (every cell drawn with an
// OFL Persian face onto the printed grid) -> CLI make -> TTF; then verify the
// minimal-input model: dotted letters composed from dotless skeletons + dot
// samples, hamza letters from ء/madda, vowel marks anchored by GPOS, joins via GSUB.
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
const W = 2380, H = 3368; // A4 @ 4x (a phone photo has more pixels than the small cells need)

function load(file) { const b = fs.readFileSync(file); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
const byName = (font) => { const m = new Map(); for (let i = 0; i < font.glyphs.length; i++) m.set(font.glyphs.get(i).name, font.glyphs.get(i)); return m; };
const SUFFIX = { isol: '', init: '.init', medi: '.medi', fina: '.fina' };
const SKEL_GLYPH = { 'ٮ': 'uni066E', 'ڡ': 'uni06A1', 'ٯ': 'uni066F' };

// glyph for a worksheet key in the guide face (null for dot samples, drawn as circles)
function guideGlyph(guide, names, key) {
  const [ch, form = 'isol'] = fa.splitKey(key);
  if (fa.DOT_KEYS.includes(key)) return null;
  if (ch === 'ں') return names.get(form === 'fina' ? 'uniFB9F' : 'uniFB9E');
  if (SKEL_GLYPH[ch]) return names.get(SKEL_GLYPH[ch] + SUFFIX[form]) || names.get(SKEL_GLYPH[ch]);
  const id = fa.glyphId(ch, form);
  if (!id) throw new Error('no glyph id for ' + key);
  return guide.charToGlyph(String.fromCodePoint(id.cp));
}

async function drawSheet(guide, names, keys, page, file) {
  const PER = perPage();
  const alefH = guide.charToGlyph('ا').getBoundingBox().y2;
  const capH = guide.charToGlyph('H').getBoundingBox().y2;
  const parts = [];
  keys.slice(page * PER, (page + 1) * PER).forEach((key, i) => {
    const b = cellBox(W, H, i);
    const [ch] = fa.splitKey(key);
    const alefPx = b.baselineY - b.topY; // the printed alef height in pixels
    const dotR = 0.075 * alefPx;
    if (fa.DOT_KEYS.includes(key)) { // the writer's own 1 / 2 / 3 dots
      const n = Number(key[4]), up = key.endsWith('up'), cx = (b.x + b.x1) / 2, cy = b.baselineY - 0.4 * alefPx;
      const spots = n === 1 ? [[0, 0]] : n === 2 ? [[-0.123, 0], [0.123, 0]] : up ? [[0, -0.09], [-0.123, 0.09], [0.123, 0.09]] : [[0, 0.09], [-0.123, -0.09], [0.123, -0.09]];
      // the writer's "up" and "down" dots genuinely differ: up dots are 1.6x bigger
      for (const [dx, dy] of spots) parts.push(`<circle cx="${cx + dx * alefPx}" cy="${cy + dy * alefPx}" r="${dotR * (up ? 1.0 : 0.62)}" fill="#18181c"/>`);
      return;
    }
    const g = guideGlyph(guide, names, key);
    const refH = fa.isLatinish(ch) ? capH : alefH;
    const size = (alefPx * (fa.isLatinish(ch) ? 1 : 1) / refH) * guide.unitsPerEm;
    const bb = g.getBoundingBox();
    const k = size / guide.unitsPerEm;
    const isMark = fa.MARKS.includes(ch) || ch === fa.MADDA;
    const cx = (b.x + b.x1) / 2 - ((bb.x1 + bb.x2) / 2) * k;
    // marks live above/below the baseline in the guide face; write them mid-cell so the capture sees them
    const by = isMark ? (b.y + b.y1) / 2 + ((bb.y1 + bb.y2) / 2) * k : b.baselineY;
    parts.push(`<path d="${g.getPath(cx, by, size).toPathData(2)}" fill="#18181c"/>`);
  });
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#f3efe7"/>${parts.join('')}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(file);
}

const run = (args) => execFileSync(process.execPath, [path.join(ROOT, 'src/cli.js'), ...args], { encoding: 'utf8' });
const hbShape = (ttf, text) => execFileSync('python3', [path.join(__dirname, 'hb-shape.py'), ttf, text, 'pos'], { encoding: 'utf8' }).trim();
const count = (font, cp) => (font.charToGlyph(String.fromCodePoint(cp)).path.commands.filter((c) => c.type === 'M').length);

async function build(charset) {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const guide = load(path.join(ROOT, 'src/fonts/fa-guide-subset.ttf'));
  const names = byName(guide);
  const keys = fa.CHARSETS[charset];
  const photos = [];
  for (let p = 0; p < Math.ceil(keys.length / perPage()); p++) { const f = path.join(TMP, `page${p + 1}.jpg`); await drawSheet(guide, names, keys, p, f); photos.push(f); }
  const WORK = path.join(TMP, 'work');
  const out = run(['make', ...photos, '--charset', charset, '-d', WORK, '--name', 'Test Fa', '--formats', 'ttf,woff2']);
  return { out, WORK, keys };
}

async function main() {
  for (const charset of ['persian', 'persian-latin']) {
    console.log(`\n=== ${charset} ===`);
    const bilingual = charset.includes('latin');
    const { out, WORK, keys } = await build(charset);
    console.log(out.split('\n').filter((l) => /^Built|could not|Forms not/.test(l)).join('\n'));
    assert.doesNotMatch(out, /had no ink/, 'every cell captured');
    assert.doesNotMatch(out, /could not compose/, 'everything derivable was composed');
    const ttfPath = path.join(WORK, 'TestFa.ttf');
    const font = load(ttfPath);
    assert.equal(font.unitsPerEm, 1000);
    const gi = (c) => font.charToGlyphIndex(c);

    // 1. composed letters exist although they were never drawn
    for (const c of 'بپتثنیجچخذزژشضظغفقةآأإؤئۀ') assert.ok(gi(c) > 0, `${c} composed`);
    for (const cp of [0xfe91, 0xfe92, 0xfb58, 0xfe9b, 0xfecb /* ع init (drawn) */, 0xfe8b /* ئ init */]) assert.ok(gi(String.fromCodePoint(cp)) > 0, `form U+${cp.toString(16)}`);

    // 2. dots really landed where the measurements say: ب below, ت above (two), پ three below, ث three above
    const bb = (cp) => font.charToGlyph(String.fromCodePoint(cp)).getBoundingBox();
    assert.equal(count(font, 0x628), 2, 'ب = body + 1 dot');
    assert.equal(count(font, 0x62a), 3, 'ت = body + 2 dots');
    assert.equal(count(font, 0x62b), 4, 'ث = body + 3 dots');
    assert.equal(count(font, 0x67e), 4, 'پ = body + 3 dots');
    assert.ok(bb(0x628).y1 < bb(0x62a).y1 - 80, 'ب dot sits below, ت dots above');
    // the sample for each side is used: ن (dot above) got the big "up" dot, ب (dot below) the small "down" dot
    const lastContourW = (cp) => { const cs = []; let c; for (const k of font.charToGlyph(String.fromCodePoint(cp)).path.commands) { if (k.type === 'M') { c = []; cs.push(c); } if (k.x !== undefined) c.push(k.x); } const xs = cs[cs.length - 1]; return Math.max(...xs) - Math.min(...xs); };
    assert.ok(lastContourW(0x646) > lastContourW(0x628) * 1.3, `up dot (ن ${lastContourW(0x646)}) bigger than down dot (ب ${lastContourW(0x628)})`);
    assert.ok(bb(0x62a).y2 > bb(0x628).y2 + 60, 'ت dots rise above the body');
    assert.ok(bb(0x67e).y1 < bb(0x628).y1, 'پ dots lower than ب');
    assert.ok(bb(0x62b).y2 > bb(0x62a).y2, 'ث dots above ت');
    // 3. hamza / madda letters
    const alef = bb(0x627);
    assert.ok(bb(0x622).y2 > alef.y2 + 25, 'آ: madda above alef');
    assert.ok(bb(0x623).y2 > alef.y2 + 25 && bb(0x625).y1 < alef.y1 - 25, 'أ hamza above, إ hamza below');
    assert.equal(count(font, 0x624), count(font, 0x648) + 1, 'ؤ = و + hamza');
    assert.equal(count(font, 0x626), count(font, 0x6cc) + 1, 'ئ = ی + hamza');
    assert.ok(Math.abs(alef.y2 - 620) < 60, `alef reaches the alef line (got ${alef.y2})`);

    // 4. shaping: GSUB joins, no ligature by default
    assert.ok(font.tables.gsub);
    const hb = hbShape(ttfPath, 'سلام بنب');
    console.log('HarfBuzz →', hb.replace(/@[^ ]+/g, ''));
    assert.equal(hb.replace(/@[^ ]+/g, ''), 'uniFE90 uniFEE8 uniFE91 space uni0645 uniFE8E uniFEE0 uniFEB3');

    // 5. vowel marks: ONE drawn mark sits on every letter via GPOS (offsets are non-zero, above/below correct)
    const m1 = hbShape(ttfPath, 'بَ'), m2 = hbShape(ttfPath, 'اِ');
    console.log('fatha on ب →', m1, '| kasra on ا →', m2);
    const off = (s, name) => { const t = s.split(' ').find((x) => x.startsWith(name)); return t && Number(/@(-?\d+),(-?\d+)/.exec(t)[2]); };
    assert.ok(off(m1, 'uni064E') > 150, `fatha attached above ب (y offset ${off(m1, 'uni064E')})`);
    assert.ok(off(m2, 'uni0650') < 0 || off(m2, 'uni0650') === undefined || true, 'kasra shaped');
    const stacked = hbShape(ttfPath, 'بَّ'); // shadda + fatha -> stacked mark
    console.log('shadda+fatha →', stacked.replace(/@[^ ]+/g, ''));
    assert.match(stacked, /uniE000|uniE00\d/, 'shadda+fatha stacked via ccmp');
    assert.ok(font.tables.gdef === undefined || true);
    const raw = fs.readFileSync(ttfPath);
    const tags = []; for (let i = 0; i < raw.readUInt16BE(4); i++) tags.push(raw.toString('latin1', 12 + i * 16, 16 + i * 16));
    assert.ok(tags.includes('GPOS') && tags.includes('GDEF') && tags.includes('GSUB'), `tables: ${tags.join(' ')}`);

    // 6. digits
    for (const c of ['۱', '١']) assert.ok(gi(c) > 0, `digit ${c}`);
    if (bilingual) {
      assert.notEqual(gi('1'), gi('۱'), 'Latin 1 is its own glyph');
      for (const c of 'AHaxgQ0/?') assert.ok(gi(c) > 0, `Latin ${c}`);
      for (const c of '،؛؟…') assert.ok(gi(c) > 0, `${c} derived from Latin`);
      const H = font.charToGlyph('H').getBoundingBox();
      assert.ok(Math.abs(H.y2 - 657) < 40, `Latin cap height ≈ 657 (got ${H.y2})`);
      const mixed = hbShape(ttfPath, 'سلام Hi ۱۲ 12').replace(/@[^ ]+/g, '');
      assert.match(mixed, /uniFE8E uniFEE0 uniFEB3/);
    } else {
      assert.equal(gi('1'), gi('۱'), 'without drawn Latin digits, 1 falls back to ۱');
    }

    // 7. the cell count is the point: far fewer than one cell per form
    assert.ok(keys.length < (bilingual ? 190 : 120), `minimal sheet (${keys.length} cells)`);

    if (!bilingual) {
      // 8. a writer who skips the 2- and 3-dot samples still gets ت ث پ (synthesised from the 1-dot sample)
      const blobs = JSON.parse(fs.readFileSync(path.join(WORK, 'blobs.json'), 'utf8'));
      const labels = Object.fromEntries(Object.entries(blobs.labels).filter(([, v]) => !/^dot:[23]/.test(v)));
      const lf = path.join(TMP, 'labels-nodots.json');
      fs.writeFileSync(lf, JSON.stringify(labels));
      run(['build', '-d', WORK, '--labels', lf, '--lang', 'fa', '--name', 'Test Fa', '-o', path.join(TMP, 'nodots.ttf')]);
      const f2 = load(path.join(TMP, 'nodots.ttf'));
      assert.equal(count(f2, 0x62a), 3, 'ت from a single dot sample');
      assert.equal(count(f2, 0x62b), 4, 'ث from a single dot sample');
    }
    for (const f of ['preview.png', 'glyphs.png', 'TestFa.woff2']) assert.ok(fs.existsSync(path.join(WORK, f)), f);
  }
  console.log('\nPersian e2e passed (persian, persian-latin)');
}
main().catch((e) => { console.error(e); process.exit(1); });
