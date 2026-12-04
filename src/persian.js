'use strict';
// Persian (Farsi) script knowledge: letters, joining behaviour, contextual
// forms, label syntax, a small shaper (used for previews/tests) and the GSUB
// lookup plan that makes the finished font join letters in any app.
//
// Proportions in data/fa-metrics.json were measured from open-source Persian
// fonts (Vazirmatn, Shabnam, Sahel, Parastoo, Mikhak, Dastkhat) - see
// tools/extract-fa-metrics.py and docs/persian-research.md.
const FORMS_CP = require('./data/fa-forms.json'); // letter -> {isol,init,medi,fina: codepoint}
const METRICS = require('./data/fa-metrics.json').forms; // 'ب/init' -> [xMin,yMin,xMax,yMax,adv,n] in alef heights

// ---- Minimal-input model -------------------------------------------------
// The writer draws only what cannot be derived:
//  * dotless SKELETONS (ٮ for ب پ ت ث ن ی ئ, ں for ن, ڡ for ف ق, ٯ for ق ...)
//  * how THEY write 1, 2 and 3 dots (dot:1 dot:2 dot:3)
//  * the hamza (ء), the madda (ٓ) and each vowel mark once
// Everything else (ب پ ت ث ن ی ئ ج چ خ ذ ز ژ ش ض ظ غ ف ق ة آ أ إ ؤ ۀ, and every
// vowel mark on every letter) is composed from those, using placements measured
// from open-source Persian fonts (data/fa-attach.json).
const SKEL = { 'ٮ': ['isol', 'init', 'medi', 'fina'], 'ں': ['isol', 'fina'], 'ڡ': ['isol', 'init', 'medi', 'fina'], 'ٯ': ['isol', 'fina'] };
const isSkel = (c) => !!SKEL[c];
const MARKS = [...'ًٌٍَُِّْ']; // vowels, tanwin, shadda, sukun (drawn once each)
const MADDA = 'ٓ';
const ABOVE_MARKS = [...'ًٌَُّْٓ'];
const BELOW_MARKS = [...'ٍِ'];
// Dots are written differently above and below a letter (e.g. ^ above vs v/∵ below), so each
// count has an "up" and a "down" sample. Bare dot:N (manual labels) is a fallback for both.
const DOT_KEYS = ['dot:1:up', 'dot:1:down', 'dot:2:up', 'dot:2:down', 'dot:3:up', 'dot:3:down'];
const DOT_ANY = [...DOT_KEYS, 'dot:1', 'dot:2', 'dot:3'];
const DOT_FA = {
  'dot:1:up': 'یک نقطه · بالای حرف', 'dot:1:down': 'یک نقطه · پایین حرف',
  'dot:2:up': 'دو نقطه · بالای حرف', 'dot:2:down': 'دو نقطه · پایین حرف',
  'dot:3:up': 'سه نقطه · بالای حرف', 'dot:3:down': 'سه نقطه · پایین حرف',
};
const A4F = ['isol', 'init', 'medi', 'fina'], AF = ['isol', 'fina'];
// [target, forms, skeleton for a form, extra]  -  extra: 'dot' (count from data) | 'hamza' | 'madda'
const sk = (ch) => (f) => `${ch}/${f}`;
const DERIVED = [
  ['ب', A4F, (f) => `ٮ/${f}`, 'dot', 1], ['پ', A4F, (f) => `ٮ/${f}`, 'dot', 3],
  ['ت', A4F, (f) => `ٮ/${f}`, 'dot', 2], ['ث', A4F, (f) => `ٮ/${f}`, 'dot', 3],
  ['ن', A4F, (f) => (f === 'isol' || f === 'fina' ? `ں/${f}` : `ٮ/${f}`), 'dot', 1],
  ['ی', ['init', 'medi'], (f) => `ٮ/${f}`, 'dot', 2],
  ['ج', A4F, sk('ح'), 'dot', 1], ['چ', A4F, sk('ح'), 'dot', 3], ['خ', A4F, sk('ح'), 'dot', 1],
  ['ذ', AF, sk('د'), 'dot', 1], ['ز', AF, sk('ر'), 'dot', 1], ['ژ', AF, sk('ر'), 'dot', 3],
  ['ش', A4F, sk('س'), 'dot', 3], ['ض', A4F, sk('ص'), 'dot', 1], ['ظ', A4F, sk('ط'), 'dot', 1],
  ['غ', A4F, sk('ع'), 'dot', 1],
  ['ف', A4F, sk('ڡ'), 'dot', 1],
  ['ق', A4F, (f) => (f === 'isol' || f === 'fina' ? `ٯ/${f}` : `ڡ/${f}`), 'dot', 2],
  ['ة', AF, sk('ه'), 'dot', 2],
  ['آ', AF, sk('ا'), 'madda'], ['أ', AF, sk('ا'), 'hamza'], ['إ', AF, sk('ا'), 'hamza'],
  ['ؤ', AF, sk('و'), 'hamza'], ['ۀ', AF, sk('ه'), 'hamza'],
  ['ئ', A4F, (f) => (f === 'isol' || f === 'fina' ? `ی/${f}` : `ٮ/${f}`), 'hamza'],
];

const FORM_NAMES = ['isol', 'init', 'medi', 'fina'];
const FORM_FA = { isol: 'جدا', init: 'آغاز', medi: 'میانی', fina: 'پایانی' };

// Right-joining letters: connect to the letter before them (on the right) only.
const RIGHT_ONLY = [...'اآأإدذرزژوؤة'];
// Core Persian alphabet in dictionary order + madda alef.
const CORE = [...'آابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی'];
const EXTRA = [...'ءئؤأإة'];
const DIGITS = [...'۰۱۲۳۴۵۶۷۸۹'];
const PUNCT = [...'،؛؟.:!-()«»٪'];
// Arabic-keyboard variants that Persian users still type; they reuse our glyphs.
const ALIASES = { 'ي': 'ی', 'ك': 'ک' };

// ء (hamza on the line) joins to nothing: isolated form only.
const NON_JOINING = ['ء'];
const isRightOnly = (c) => RIGHT_ONLY.includes(c);
const isLetter = (c) => !!FORMS_CP[c] || !!ALIASES[c];
const joinsLeft = (c) => isLetter(c) && !isRightOnly(ALIASES[c] || c) && !NON_JOINING.includes(c); // dual-joining

/** Forms a letter can take. */
function formsOf(c) {
  if (SKEL[c]) return SKEL[c];
  if (NON_JOINING.includes(c)) return ['isol'];
  return isRightOnly(c) ? ['isol', 'fina'] : FORM_NAMES;
}

/** Label keys the user must draw for a character list, e.g. ['ب/isol','ب/init',…]. */
function keysFor(chars) {
  const out = [];
  for (const c of chars) {
    if (isLetter(c)) for (const f of formsOf(c)) out.push(`${c}/${f}`);
    else out.push(c);
  }
  return out;
}

const LAM = 'ل';
const LAM_ALEF = { 'لا': 'ا', 'لآ': 'آ' };
// Optional lam-alef ligature (لا). Not in the printed worksheets: by default ل + ا
// are simply lam + alef joined. It is only built if labelled by hand (لا/isol, لا/fina).

// English side of a bilingual font: letters, Latin digits (drawn separately from ۰-۹) and punctuation.
const LATIN = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
const LATIN_DIGITS = [...'0123456789'];
const LATIN_PUNCT = [...`,;?'"@#&+/$%=_*`];
const isLatinish = (c) => /^[A-Za-z0-9]$/.test(c) || LATIN_PUNCT.includes(c);
const isLatinLetter = (c) => /^[A-Za-z]$/.test(c);

// Drawn letters (everything not derivable). ی is drawn only isolated/final (dotless);
// its initial/medial forms are ٮ + two dots.
const DRAWN_LETTERS = [...'ادروحسصطعکگلمه'];
const SKEL_KEYS = Object.entries(SKEL).flatMap(([c, fs]) => fs.map((f) => `${c}/${f}`));
const LETTER_KEYS = [...keysFor(DRAWN_LETTERS), 'ی/isol', 'ی/fina'];
const MARK_KEYS = ['ء', MADDA, ...MARKS];
const COMMON_PUNCT = [...'.:!-()«»٪'];
const FA_ONLY_PUNCT = [...'،؛؟']; // derived from Latin , ; ? when a Latin sheet is drawn
const SYMBOLS = [...'“”‘’﷼'];
const persianCore = (punct) => [...SKEL_KEYS, ...LETTER_KEYS, ...DOT_KEYS, ...MARK_KEYS, ...DIGITS, ...punct, ...SYMBOLS];
const latinPart = [...LATIN, ...LATIN_DIGITS, ...LATIN_PUNCT];
const CHARSETS = {
  persian: persianCore([...FA_ONLY_PUNCT, ...COMMON_PUNCT]),
  // bilingual: + English letters, Latin digits, punctuation. ، ؛ ؟ are derived from Latin , ; ?
  'persian-latin': [...persianCore(COMMON_PUNCT), ...latinPart],
};
// Older names: every derivable letter (ئ ؤ أ إ ة ۀ آ ...) is now built from the minimal set.
CHARSETS['persian-full'] = CHARSETS.persian;
CHARSETS['persian-latin-full'] = CHARSETS['persian-latin'];

/** Parse a label ("ب/init", "ب", "لا/fina", "۱") → {ch, form, key} or null. */
function parseLabel(label) {
  if (!label) return null;
  const s = label.normalize('NFC').trim();
  if (DOT_ANY.includes(s)) return { ch: s, form: 'isol', key: s, dot: true };
  const m = /^(.+?)(?:\/(isol|init|medi|fina))?$/.exec(s);
  if (!m) return null;
  let ch = m[1];
  let form = m[2];
  ch = ALIASES[ch] || ch;
  const isLiga = !!LAM_ALEF[ch];
  if (![...ch].length || ([...ch].length > 1 && !isLiga)) return null;
  if (SKEL[ch]) {
    form = form || 'isol';
    return SKEL[ch].includes(form) ? { ch, form, key: `${ch}/${form}`, skel: true } : { error: `${ch} has no "${form}" form` };
  }
  if (MARKS.includes(ch) || ch === MADDA) return { ch, form: 'isol', key: ch, mark: true };
  if (!form) form = 'isol';
  if (isLetter(ch) && !formsOf(ch).includes(form)) return { error: `${ch} has no "${form}" form (it never joins to the following letter)` };
  if (!isLetter(ch) && !isLiga && m[2] && m[2] !== 'isol') return { error: `"${ch}" has no contextual forms` };
  if (isLiga && !['isol', 'fina'].includes(form)) return { error: 'lam-alef only has isol and fina forms' };
  return { ch, form, key: isLetter(ch) || isLiga ? `${ch}/${form}` : ch };
}

/** Split a glyph key into [char, form]; '/' itself is a valid character. */
function splitKey(key) {
  const m = /^(.+)\/(isol|init|medi|fina)$/.exec(key);
  return m ? [m[1], m[2]] : [key, undefined];
}
const TATWEEL = 'ـ';
/** Which sides of this glyph connect to neighbours. */
const joinsOf = (ch, form) => (ch === TATWEEL ? { left: true, right: true } : isLetter(ch) || isSkel(ch) || LAM_ALEF[ch] ? joins(form) : { left: false, right: false });
function joins(form) { return ({ left: form === 'init' || form === 'medi', right: form === 'fina' || form === 'medi' }); }

/** Glyph name + Unicode for a key. Contextual forms use the standard presentation-form code points. */
function glyphId(ch, form) {
  if (LAM_ALEF[ch]) return { name: form === 'isol' ? 'uniFEFB' : 'uniFEFC', cp: form === 'isol' ? 0xfefb : 0xfefc, lig: true };
  if (!isLetter(ch)) {
    const cp = ch.codePointAt(0);
    return { name: 'uni' + cp.toString(16).toUpperCase().padStart(4, '0'), cp };
  }
  const cp = form === 'isol' ? ch.codePointAt(0) : FORMS_CP[ch] && FORMS_CP[ch][form];
  if (!cp) return null;
  return { name: 'uni' + cp.toString(16).toUpperCase().padStart(4, '0'), cp };
}

/** Expected ink box of a form, in alef-height units, or undefined. */
function expected(ch, form) {
  const m = METRICS[`${ch}/${form}`];
  return m && { xMin: m[0], yMin: m[1], xMax: m[2], yMax: m[3], adv: m[4] };
}

/**
 * Pick the contextual form of each character in a string (Unicode joining
 * rules for Persian: dual-joining + right-joining letters, ZWNJ breaks joins).
 * Returns [{ch, form}] in logical (typing) order, lam+alef already ligated.
 */
function shape(text, { liga = false } = {}) {
  const chars = [...text.normalize('NFC')].map((c) => ALIASES[c] || c);
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (liga && c === LAM && LAM_ALEF[LAM + chars[i + 1]]) {
      out.push({ ch: LAM + chars[i + 1], form: 'isol', lam: true });
      i++;
      continue;
    }
    out.push({ ch: c, form: 'isol' });
  }
  for (let i = 0; i < out.length; i++) {
    const g = out[i];
    if (!isLetter(g.ch) && !LAM_ALEF[g.ch]) continue;
    const prev = out[i - 1];
    const next = out[i + 1];
    // previous letter connects forward iff it is dual-joining (lam-alef never does)
    if (NON_JOINING.includes(g.ch)) continue;
    const fromPrev = !!prev && !LAM_ALEF[prev.ch] && isLetter(prev.ch) && joinsLeft(prev.ch);
    const toNext = !!next && (isLetter(next.ch) || LAM_ALEF[next.ch]) && (LAM_ALEF[g.ch] ? false : joinsLeft(g.ch));
    if (LAM_ALEF[g.ch]) {
      g.form = fromPrev ? 'fina' : 'isol';
      continue;
    }
    g.form = fromPrev && toNext ? 'medi' : fromPrev ? 'fina' : toNext ? 'init' : 'isol';
  }
  return out;
}

/**
 * GSUB plan: which glyph names to substitute, in lookup order.
 * @param {Set<string>} have keys present in the font ('ب/init' …)
 * @returns {{init:[string,string][], medi:…, fina:…, ligas:[string[],string][]}} glyph-name pairs
 */
function gsubPlan(have) {
  const plan = { init: [], medi: [], fina: [], ligas: [] };
  for (const key of have) {
    const [ch, form] = splitKey(key);
    if (!isLetter(ch) || form === 'isol') continue;
    const iso = have.has(`${ch}/isol`) && glyphId(ch, 'isol');
    const to = glyphId(ch, form);
    if (iso && to) plan[form].push([iso.name, to.name]);
  }
  for (const [lig, alef] of Object.entries(LAM_ALEF)) {
    const aFina = have.has(`${alef}/fina`) && glyphId(alef, 'fina');
    if (!aFina) continue;
    for (const [lamForm, ligForm] of [['init', 'isol'], ['medi', 'fina']]) {
      const lam = have.has(`${LAM}/${lamForm}`) && glyphId(LAM, lamForm);
      if (lam && have.has(`${lig}/${ligForm}`)) plan.ligas.push([[lam.name, aFina.name], glyphId(lig, ligForm).name]);
    }
  }
  return plan;
}

module.exports = {
  FORM_NAMES, FORM_FA, CORE, EXTRA, DIGITS, PUNCT, ALIASES, LAM_ALEF, CHARSETS, DOT_ANY, SKEL, isSkel, MARKS, MADDA, ABOVE_MARKS, BELOW_MARKS, DOT_KEYS, DOT_FA, DERIVED, LATIN, LATIN_DIGITS, LATIN_PUNCT, isLatinish, isLatinLetter,
  isLetter, isRightOnly, joinsLeft, formsOf, keysFor, parseLabel, joins, joinsOf, splitKey, glyphId, expected, shape, gsubPlan,
};
