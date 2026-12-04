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
// extra symbols for the -full sheets: curly quotes, ellipsis, Persian decimal/thousands separators, rial sign
const SYMBOLS = [...'“”‘’…٫٬﷼'];
const LATIN = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
const LATIN_DIGITS = [...'0123456789'];
const LATIN_PUNCT = [...`,;?'"@#&+/$%=_*`];
const isLatinish = (c) => /^[A-Za-z0-9]$/.test(c) || LATIN_PUNCT.includes(c);
const isLatinLetter = (c) => /^[A-Za-z]$/.test(c);

const CHARSETS = {
  persian: [...keysFor(CORE), ...DIGITS, ...PUNCT],
  'persian-full': [...keysFor([...CORE, ...EXTRA]), ...DIGITS, ...PUNCT, ...SYMBOLS],
  // bilingual: Persian + English letters + both digit sets (۱۲۳ and 123 drawn separately)
  'persian-latin': [...keysFor(CORE), ...DIGITS, ...PUNCT, ...LATIN, ...LATIN_DIGITS, ...LATIN_PUNCT],
  'persian-latin-full': [...keysFor([...CORE, ...EXTRA]), ...DIGITS, ...PUNCT, ...SYMBOLS, ...LATIN, ...LATIN_DIGITS, ...LATIN_PUNCT],
};

/** Parse a label ("ب/init", "ب", "لا/fina", "۱") → {ch, form, key} or null. */
function parseLabel(label) {
  if (!label) return null;
  const s = label.normalize('NFC').trim();
  const m = /^(.+?)(?:\/(isol|init|medi|fina))?$/.exec(s);
  if (!m) return null;
  let ch = m[1];
  let form = m[2];
  ch = ALIASES[ch] || ch;
  const isLiga = !!LAM_ALEF[ch];
  if (![...ch].length || ([...ch].length > 1 && !isLiga)) return null;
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
const joinsOf = (ch, form) => (ch === TATWEEL ? { left: true, right: true } : isLetter(ch) || LAM_ALEF[ch] ? joins(form) : { left: false, right: false });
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
  FORM_NAMES, FORM_FA, CORE, EXTRA, DIGITS, PUNCT, ALIASES, LAM_ALEF, CHARSETS, SYMBOLS, LATIN, LATIN_DIGITS, LATIN_PUNCT, isLatinish, isLatinLetter,
  isLetter, isRightOnly, joinsLeft, formsOf, keysFor, parseLabel, joins, joinsOf, splitKey, glyphId, expected, shape, gsubPlan,
};
