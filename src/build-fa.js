'use strict';
// Persian build: labeled crops -> placed glyphs -> TTF with joining (GSUB) ->
// previews + a self-audit of what is missing or looks off.
const fs = require('fs');
const path = require('path');
const fa = require('./persian');
const { placeFaGlyph } = require('./metrics-fa');
const { buildFaTTF, withAliases } = require('./assemble-fa');
const { derive, markGlyphs } = require('./derive-fa');
const { trace, adjustWeight } = require('./trace');
const { trimConnectors } = require('./trim-fa');
const { skeletonOf, restroke } = require('./stroke-fa');
const { ALEF, LATIN_CAP } = require('./metrics-fa');
const { toWoff, toWoff2, fontFaceCSS } = require('./assemble');
const { renderFaPreview, renderFaGlyphSheet } = require('./preview-fa');

const hasPersian = (s) => /[؀-ۿ‌]/.test(s || '');

async function buildFa(dir, opt, blobs, labels) {
  if (opt.words) {
    // Whole-word handwriting is the main source: letters cut from the natural flow come first,
    // the single-letter cells fill in whatever the words did not cover (rescaled to match).
    const { captureWords } = require('./words-fa');
    const photos = String(opt.words).split(',').map((x) => x.trim()).filter(Boolean);
    const W = await captureWords(photos, dir);
    console.log(`  Words: cut ${W.wordsUsed} handwritten words into ${W.blobs.length} letter forms (${W.wordsFailed} words could not be cut and were skipped).`);
    const wordH = {};
    for (const b of W.blobs) wordH[W.labels[b.id]] = b.frame.baselineRow - blobs.pad;
    const ratios = [];
    for (const b of blobs.blobs) {
      const l = labels[b.id];
      if (b.frame && l && wordH[l] && b.frame.baselineRow - blobs.pad > 4) ratios.push(wordH[l] / (b.frame.baselineRow - blobs.pad));
    }
    ratios.sort((a, c) => a - c);
    const kc = ratios.length ? ratios[ratios.length >> 1] : 1;
    console.log(`  Single-letter cells are ${Math.round(kc * 100)}% of the size you write in words: cell shapes are rescaled to match.`);
    const cells = blobs.blobs.map((b) => (b.frame ? { ...b, frame: { ...b.frame, alefPx: W.alefPx / kc } } : b));
    blobs = { ...blobs, blobs: [...W.blobs, ...cells] };
    labels = { ...labels, ...W.labels };
    opt = { ...opt, xscale: opt.xscale || '1' };
  }
  const smooth = Number(opt.smooth);
  const weight = Math.max(-2, Math.min(2, Number(opt.weight)));
  const drawn = [];
  const seen = new Set();
  const problems = [];
  let trimmed = 0;
  // Size: Persian letters are all sized against the writer's OWN alef/lam height,
  // not the printed line (people write smaller or taller than the guide).
  let kAlef = 1;
  {
    const ks = [];
    for (const b of blobs.blobs) {
      const l = fa.parseLabel(labels[b.id] || '');
      if (!l || l.error || !b.frame) continue;
      const tall = (l.ch === 'ا' && (l.form === 'isol' || l.form === 'fina')) || (l.ch === 'ل' && (l.form === 'init' || l.form === 'medi'));
      if (tall) ks.push((b.frame.baselineRow - blobs.pad) / b.frame.alefPx);
    }
    ks.sort((a, b) => a - b);
    if (ks.length) {
      const m = ks[ks.length >> 1];
      if (opt.sizeToAlef && (m < 0.85 || m > 1.2)) kAlef = Math.max(0.3, Math.min(1.5, m));
    }
    if (kAlef !== 1) console.log('  Your alef/lam are ' + Math.round(kAlef * 100) + '% of the printed alef line: Persian letters are sized to your own alef.');
  }
  // One pen for every glyph: measure each glyph's stroke (font units) and pick the median.
  const skel = new Map();
  let penUnits = 0;
  const pens = { lat: 0, per: 0 };
  if (!opt.keepPressure) {
    const lat = [], per = [];
    for (const b of blobs.blobs) {
      const l = fa.parseLabel(labels[b.id] || '');
      if (!l || l.error || !b.frame) continue;
      const small = l.dot || l.mark || l.ch === fa.MADDA;
      const sk = await skeletonOf(fs.readFileSync(path.join(dir, b.crop)), { blobs: !!l.dot });
      if (!sk.len) continue;
      const isL = fa.isLatinish(l.ch);
      const su = isL ? LATIN_CAP / b.frame.alefPx : ALEF / (b.frame.alefPx * kAlef);
      skel.set(b.id, { sk, su, isL });
      if (!small && !/[.,:;!'"٫…،؛]/.test(l.ch)) (isL ? lat : per).push(sk.thickness * su);
    }
    const med = (a) => (a.sort((x, y) => x - y), a[a.length >> 1]);
    // each script keeps the weight of the writer's own hand; inside a script every stroke is the same width
    pens.lat = lat.length >= 5 ? med(lat) : 0;
    pens.per = per.length >= 5 ? med(per) : 0;
    penUnits = pens.lat || pens.per;
    if (penUnits) console.log('  One pen width per script: Persian ' + Math.round(pens.per) + ', Latin ' + Math.round(pens.lat) + ' units (pressure differences removed).');
  }
  for (const blob of blobs.blobs) {
    const raw = labels[blob.id];
    if (!raw) continue;
    const label = fa.parseLabel(raw);
    if (!label || label.error) {
      console.warn(`  ! blob ${blob.id} label "${raw}": ${label ? label.error : 'not understood'} - skipped`);
      continue;
    }
    if (seen.has(label.key)) { console.warn(`  ! duplicate ${label.key} (blob ${blob.id}) - keeping the first`); continue; }
    seen.add(label.key);
    let png = fs.readFileSync(path.join(dir, blob.crop));
    if (penUnits && skel.has(blob.id) && !label.dot) { const e = skel.get(blob.id); const f = label.dot ? 0.65 : 0.5; const pu = (e.isL ? pens.lat : pens.per) || penUnits; png = await restroke(e.sk, pu / e.su * f, !!label.dot); }
    let useBlob = blob;
    { const t = await trimConnectors(png, blob, blobs.pad, label); if (t.blob) useBlob = t.blob; if (t.cut) { png = t.png; trimmed++; } }
    if (kAlef !== 1 && !fa.isLatinish(label.ch) && useBlob.frame) useBlob = { ...useBlob, frame: { ...useBlob.frame, alefPx: useBlob.frame.alefPx * kAlef } };
    png = await adjustWeight(png, weight);
    const d = await trace(png, { smooth });
    if (!d) { console.warn(`  ! ${label.key} traced to nothing - skipped`); continue; }
    const placed = placeFaGlyph(d, useBlob, blobs.pad, label, fa.isLatinish(label.ch) ? 1 : (Number(opt.xscale) || 1));
    const { ratio } = placed;
    if (ratio && (ratio.h > 1.7 || ratio.h < 0.5 || ratio.w > 2.2 || ratio.w < 0.4)) {
      problems.push(`${label.key} is ${(ratio.w).toFixed(1)}x wide / ${(ratio.h).toFixed(1)}x tall compared with typical Persian proportions - check the crop or the label`);
    }
    drawn.push({ ch: label.ch, form: label.form, key: label.key, internal: !!(label.skel || label.dot || label.mark), ...placed, source: blob.crop });
  }
  if (trimmed) console.log('  Trimmed stretched connecting strokes on ' + trimmed + ' forms (kept a short standard connector).');
  if (!drawn.length) { console.error('No glyphs to build. Check your labels.'); process.exit(1); }

  // compose everything that was not drawn (dotted letters, hamza letters, ، ؛ ؟ …)
  const byKey = new Map(drawn.map((g) => [g.key, g]));
  const { glyphs: derived, notes } = derive(byKey);
  const { marks, stacks } = markGlyphs(byKey);
  const all = [...drawn.filter((g) => !g.internal), ...derived];
  const seenKeys = new Set(all.map((g) => g.key));
  for (const k of seenKeys) seen.add(k);

  const name = opt.name;
  const base = opt.out ? opt.out.replace(/\.\w+$/, '') : path.join(dir, name.replace(/\s+/g, ''));
  fs.mkdirSync(path.dirname(path.resolve(base)), { recursive: true });
  const { ttf, placed } = buildFaTTF(name, withAliases(all), { marks, stacks });
  const formats = opt.formats.split(',').map((s) => s.trim().toLowerCase());
  const written = [];
  if (formats.includes('ttf') || opt.out) { fs.writeFileSync(`${base}.ttf`, ttf); written.push(`${base}.ttf`); }
  if (formats.includes('woff')) { fs.writeFileSync(`${base}.woff`, toWoff(ttf)); written.push(`${base}.woff`); }
  if (formats.includes('woff2')) { fs.writeFileSync(`${base}.woff2`, await toWoff2(ttf)); written.push(`${base}.woff2`); }
  if (formats.includes('css')) { fs.writeFileSync(`${base}.css`, fontFaceCSS(name, path.basename(base))); written.push(`${base}.css`); }

  const manifest = {
    lang: 'fa', name, unitsPerEm: 1000, smooth, weight,
    glyphs: Object.fromEntries(all.map((g) => [g.key, { d: g.d, advance: g.advance, source: g.source, mode: g.mode, derived: !!g.derived }])),
    marks: [...marks, ...stacks].map((m) => ({ ch: m.ch, d: m.d, above: m.above, stack: m.stack })),
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  await renderFaPreview(manifest, path.join(dir, 'preview.png'));
  await renderFaGlyphSheet(manifest, path.join(dir, 'glyphs.png'));

  console.log(`Built ${all.length} glyphs (${all.length - derived.length} drawn, ${derived.length} composed from your skeletons, dots and marks; +${placed.length - all.length} aliases; ${marks.length + stacks.length} vowel marks) → ${written.join(', ')}`);
  for (const n of notes) console.warn(`  ? could not compose ${n}`);
  console.log(`Preview: ${path.join(dir, 'preview.png')}  Glyph sheet: ${path.join(dir, 'glyphs.png')}`);
  const modes = new Set(drawn.map((g) => g.mode));
  if (modes.has('band')) console.log('Note: some glyphs were placed by typical proportions (no printed baseline). Use the printed worksheet for best joining.');
  // what is missing, by letter
  const missing = [];
  for (const c of fa.CORE) for (const f of fa.formsOf(c)) if (!seen.has(`${c}/${f}`)) missing.push(`${c}/${f}`);
  if ([...seen].some(fa.isLatinish)) {
    const lm = [...fa.LATIN, ...fa.LATIN_DIGITS].filter((c) => !seen.has(c));
    if (lm.length) console.log(`Latin glyphs not in this font yet: ${lm.join(' ')}`);
  }
  if (missing.length) console.log(`Forms not in this font yet (${missing.length}): ${missing.slice(0, 40).join(' ')}${missing.length > 40 ? ' …' : ''}`);
  for (const p of problems) console.warn(`  ? ${p}`);
  return { written, missing, problems };
}

module.exports = { buildFa, hasPersian };
