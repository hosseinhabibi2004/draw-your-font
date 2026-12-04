---
name: draw-your-font-fa
description: Turn a photo of Persian (Farsi) handwriting into a real installable font (TTF/WOFF/WOFF2) that joins letters correctly in any app. Use when the user writes in Persian or mentions فونت دست‌خط، خط من، فونت فارسی از روی دست‌نویس، تبدیل خط به فونت، قالب/برگه فونت فارسی, or asks for a Persian/Farsi handwriting font, a Persian font template/worksheet, or to refine one made earlier (thicker, smoother, fix a letter). Not for choosing or identifying existing Persian fonts (Vazirmatn, Shabnam, …) - only for building a font from the user's own handwriting.
---

# draw-your-font-fa · فونت از روی خط دست‌نویس فارسی

Photo of Persian handwriting in → installable, **joining** font out. Reply in the
user's language (Persian if they wrote Persian). You do the seeing and the
judging; the CLI does all geometry. Never edit SVG paths or coordinates.

## Why Persian is different (read once)

Persian letters change shape with position: isolated (جدا), initial (آغاز),
medial (میانی), final (پایانی). A usable font needs every form, and the forms must
meet on one baseline. So this flow is **sheet-first**: a printed worksheet whose
cells say exactly which form goes where. There is no recognition step and
nothing to guess, and the printed baseline gives every glyph the same origin
and scale. Freeform photos of connected words cannot be cut into letters
reliably - don't try; offer the worksheet.

Without a Latin worksheet the font is Persian-only; Latin digits then fall back to the Persian digit glyphs. With it, `1` and `۱` are different glyphs, Arabic-Indic digits (١٢٣) reuse the Persian ones, and mixed Persian/English text keeps Persian joined and Latin unjoined.

Seven letters never join to the next letter (ا د ذ ر ز ژ و), so they have only
isolated + final. There is no separate لا (lam-alef) cell: ل + ا are simply lam and alef joined (an optional ligature exists only via hand labels `لا/isol`, `لا/fina`). The built font
contains GSUB `init/medi/fina/rlig`, so ZWNJ (نیم‌فاصله), Arabic ي/ك and Latin or
Arabic-Indic digits all work without extra effort.

## Setup (once per session)

`node <skill-dir>/scripts/resolve-cli.js` prints the CLI invocation; paste it
wherever `$DYF` appears (shell variables do not persist between calls). If it
errors, run `npm install` where it says. Needs Node ≥ 18. Everything is local;
nothing is uploaded.

## Flow

**1. Worksheet.** Ask which they need:
- `persian` - Persian only, 5 pages (`persian-full` adds ئ ء ؤ أ إ ة).
- `persian-latin` - **bilingual**: adds English A-Z a-z, Latin digits 0-9 and `, ; ? ' " @ # & + / $ % = _ *`, 7 pages (**`persian-latin-full`**: 8 pages, adds ء ئ ؤ أ إ ة and the symbols “ ” ‘ ’ … ٫ ٬ ﷼ - the recommended default). Persian digits ۰-۹ and Latin digits are separate cells and separate glyphs, so each can have its own style. Default to this if they mention English, mixed text, or websites/UI.

```bash
$DYF template -o fa.pdf --charset persian-latin   # or: persian
```

Tell the user: print on A4; dark pen ≥0.5 mm; one form per box, cells run
**right to left**; sit on the solid baseline, alef reaches the dashed top line;
connecting strokes must end **at the small tick marks**, not at the box edge;
Latin letters: capitals and digits reach the top line, lowercase stops at the second dashed line (x-height), g/p/y descend below the baseline. Then one straight-on, evenly lit photo of each whole page, in page order.
`fa-map.txt` next to the PDF lists every cell.

**2. Build from the photos** (all pages, in order):

```bash
$DYF make p1.jpg … p7.jpg --charset persian-latin --name "Khatt-e Man" -d work
```

The `--name` should be Latin letters (font family names with Persian text break
some installers); ask once if unclear. Read the build output:
- "had no ink" → that cell was skipped; list the forms and ask them to fill and re-shoot that page.
- "run past their edge" → stroke crossed the box; ask to rewrite smaller.
- `?` lines (proportion warnings) → look at the crop before trusting that glyph.
- "Forms not in this font yet" → missing forms render as the isolated shape; tell the user which letters.

**3. Judge like an art director.** Read `work/preview.png` (RTL specimen at four
sizes, joined exactly as the font joins) and `work/glyphs.png` (every form on a
baseline, labeled `U+0628 init`). Check, in this order:
1. **Joins**: do strokes meet on one baseline with no gaps or steps? A gap/step
   at a specific connection → that form's stroke ended off the baseline.
2. **Dots**: ب پ ت ث ن ی ج چ خ ز ژ ش ض ظ غ ف ق: right count, not merged into the body.
3. **Look-alikes**: ر/و, ع/غ, ف/ق, ه initial vs medial, ک/گ.
4. Heavy or hairline strokes (`--weight`), jagged edges (`--smooth`).

**4. Refine** (rebuilds from stored crops; no re-photographing):

| User says | Do |
|---|---|
| ضخیم‌تر / thicker | `build -d work --lang fa --weight 1` (max 2) |
| نازک‌تر / thinner | `--weight=-1` (needs `=`) |
| نرم‌تر / smoother | `--smooth 1.5` (max 2) |
| web: woff2 + css | `--formats ttf,woff2,css` |
| custom text | `preview -d work --text "…"` |
| one bad form | show `work/crops/<id>.png`; offer re-write + re-shoot of that page |

**5. Deliver.** Give the path (`work/<Name>.ttf`) and install steps (macOS:
double-click → Install Font; Windows: right-click → Install). Mention missing
forms. Offer web formats and a legibility read (below). Fine print: keep
`letter-spacing: 0` in CSS for Persian - it breaks joins.

## Labels (only if you must label by hand)

`--labels work/labels.json` maps cell/blob id → key: `"ب"` = isolated,
`"ب/init"`, `"ب/medi"`, `"ب/fina"`, digits `"۱"`,
punctuation `"،"`. A key a letter cannot take (e.g. `د/init`) is rejected.
Worksheet captures carry their labels already - you normally never touch this.

## Legibility read (offer, never gate)

```bash
$DYF preview -d work --text "ما همه با هم می‌توانیم. ۱۲۳۴۵۶۷۸۹۰ شب بخیر" -o work/legibility.png
```

Give an honest, kind score /10 for body text and the 2-3 most confusable pairs
(ب پ ت ث ن ی تک‌نقطه‌ها؛ ج چ ح خ؛ ر ز؛ ف ق) with one concrete fix each (bigger dots, more
distinct tails). Display use (titles, notes) is more forgiving than paragraphs.

## Known limits (be upfront)

- Cell capture assumes a straight-on photo of the whole page. Tilted/cropped pages mis-place cells.
- Placement uses the printed baseline; handwriting that wanders far off it will show steps at joins.
- No kerning/mark positioning yet: Arabic diacritics (حرکات) and hamza-above (ٔ) are not in the font.
- Not tested on real photos of every pen type - a first build is a draft; iterate.

More: [references/research.md](references/research.md) (what the open-source Persian fonts taught the metrics).
