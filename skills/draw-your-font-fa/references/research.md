# Research notes: what open-source Persian fonts taught this skill

Studied (all cloned read-only; code from unlicensed repos was **not** copied):

| Repo | License | What it is | What we took |
|---|---|---|---|
| rastikerdar/vazirmatn (+ vazir-font) | OFL | The reference Persian UI font. Built in FontForge, variable via fontmake. | Shaping architecture; proportions; the guide font on the worksheet (subset, OFL kept in `src/fonts/`). |
| rastikerdar/shabnam-font, sahel-font, parastoo-font | OFL | Sans / naskh-flavoured Persian faces | Proportion statistics (median across fonts) |
| aminabedi68/Mikhak | OFL | Mono-width semi-handwriting face | Proportions of a hand-feel design |
| dastyar-io/dastkhat-font | OFL | UI font derived from Vazirmatn with geometric dots (not handwriting) | Confirms the Vazirmatn lineage; dot-style variants (square/round/bar) are a design axis we leave to the user's own dots |
| mahdyar/dastkhat | none stated | Browser app: draw each letter's isolated + joining forms → TTF | Validates the data model (7 letters isol+fina only, others 4 forms; GSUB init/medi/fina). Idea only. |
| maxi08aidot/kor-your-font | MIT | Korean fork of draw-your-font | The pattern: cell-addressed worksheet capture instead of recognition; measured audits; "take proportions from the writer, not from printed fonts". |

## Findings

1. **Shaping is data, not drawing.** Vazirmatn keeps base letters in the Arabic
   block and swaps to Presentation-Forms glyphs (`uniFE91` …) through GSUB
   `init`/`medi`/`fina` single substitutions, with `rlig` for lam-alef and
   `ccmp`/`mark` for diacritics. We reproduce exactly that, using the standard
   Unicode presentation code points, so the output also works in renderers
   that only read the cmap.
2. **Form inventory.** 25 dual-joining letters × 4 forms + 7 right-joining ×
   2 (+ آ) = 114 letter cells; with digits and punctuation 138 cells (5 A4
   pages). Lam-alef ligature (ﻻ) is deliberately left out of the worksheet:
   handwriting just joins ل and ا. `persian-full` adds ئ ء ؤ أ إ ة.
3. **Connections overlap.** In every font measured, joining edges poke ~0.03
   alef-heights past the advance box (init/medi `xMin ≈ -0.028`), so adjacent
   strokes fuse. We apply the same overlap; non-joining edges get ≈0.073.
4. **One baseline.** The connecting stroke sits at y=0 in all forms. Scaling
   each glyph to its own box (what the Latin flow does) would put joins at
   different heights, hence the printed baseline and uniform scale.
5. **Proportions** (`src/data/fa-metrics.json`, re-create with
   `tools/extract-fa-metrics.py`): alef = 1.0 unit; descenders to ≈ -0.34…-0.55,
   dots up to ≈ 1.1. Used only as a *sanity check* in cell mode and as the
   fallback for photos without a printed baseline. (Korean fork's lesson:
   printed-font proportions disagree with real handwriting - never impose
   them when the writer's own measurements exist.)
6. **Typographic gotchas worth surfacing to users:** ZWNJ must be a zero-width
   non-joining glyph; Arabic ي ك are still typed by Persians (aliased);
   Persian vs Arabic-Indic digits (06F0 vs 0660) differ for ۴ ۵ ۶ (aliased);
   never use CSS `letter-spacing` on Persian.

7. **Minimal input (Korean fork's "derive" idea applied to Persian).** Nine families of
   letters are one skeleton plus dots: ٮ → ب پ ت ث (ن ی ئ medial), ح → ج چ خ, د → ذ, ر → ز ژ,
   س → ش, ص → ض, ط → ظ, ع → غ, ڡ/ٯ → ف ق; hamza letters are ا و ه ی-skeletons + ء.
   `tools/extract-fa-attach.py` measures, per target form, where the extra ink sits relative to the
   dotless body (fraction across the body, distance above/below in alef units, 2- and 3-dot
   arrangement - ث/ش apex up, پ/چ apex down). Cells to draw dropped from 236 to 102.
   Only placements are taken from fonts; shapes and sizes come from the writer.

## Not done yet (ideas)

- Mark positioning (GPOS) and diacritics; hamza above (نمونهٔ).
- Perspective/skew-tolerant cell registration (corner marks).
- Deriving ک→گ (second stroke) and medial/initial forms from each other.
- Per-letter mark anchors (mark/mkmk tuned like Vazirmatn's GPOS) and marks in the preview image.
- `kern` pairs; stylistic alternates (kashida/tatweel, ss01 Persian digits).
- Audit loop (`audit` / `refine`) with objective join-gap measurement.
