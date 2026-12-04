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
medial (میانی), final (پایانی), and they must meet on one baseline. So this flow is
**sheet-first**: a printed worksheet whose cells say exactly which shape goes where.
No recognition step, nothing to guess; the printed baseline gives every glyph the
same origin and scale.

**The writer draws the minimum; the tool composes the rest.** The worksheet asks only for
- **dotless skeletons** ٮ (for ب پ ت ث ن ی ئ), ں, ڡ, ٯ, plus the letters that have no dots (ا د ر و ح س ص ط ع ک گ ل م ه, and ی isolated/final) in each position;
- **their own 1, 2 and 3 dots, written separately for ABOVE a letter and BELOW it** (`dot:N:up` / `dot:N:down`; people write ^ above but v or ∵ below). A missing sample falls back to the other side (3 dots turned 180°), then to the 1-dot sample;
- **ء, مدّ (ٓ) and each vowel mark once** (َ ُ ِ ً ٌ ٍ ّ ْ).

From those it builds ب پ ت ث ن ی ج چ خ ذ ز ژ ش ض ظ غ ف ق ة آ أ إ ؤ ئ ۀ (dot/hamza
positions measured from Vazirmatn, Shabnam, Sahel, Parastoo, Mikhak, Dastkhat; sizes and
shapes are the writer's own), and one drawn vowel mark attaches to every letter (GPOS), with
shadda+vowel stacking (ccmp). With a Latin sheet, ، ؛ ؟ are the Latin , ; ? turned/mirrored and
… is three dots. A form the writer *does* draw by hand always wins over the composed one.

No separate لا (lam-alef) cell: ل + ا are simply lam and alef joined. GSUB `init/medi/fina`
make ZWNJ (نیم‌فاصله), Arabic ي/ك and Latin/Arabic-Indic digits work without extra effort.
Freeform photos of connected words cannot be cut into letters reliably - offer the worksheet.

## Setup (once per session)

`node <skill-dir>/scripts/resolve-cli.js` prints the CLI invocation; paste it
wherever `$DYF` appears (shell variables do not persist between calls). If it
errors, run `npm install` where it says. Needs Node ≥ 18. Everything is local;
nothing is uploaded.

## Flow

**1. Worksheet.** Ask which they need:
- `persian` - Persian only: 102 cells, 2 pages.
- `persian-latin` - **bilingual** (default if they mention English, mixed text, websites/UI): adds English A-Z a-z, Latin digits 0-9 and `, ; ? ' " @ # & + / $ % = _ *`: 3 pages (60 small cells each; alef ≈ 9 mm, ordinary handwriting size). Persian digits ۰-۹ and Latin digits are separate cells and glyphs.

(`persian-full` / `persian-latin-full` still work as aliases: everything derivable is always built.)

```bash
$DYF template -o fa.pdf --charset persian-latin   # or: persian
```

Tell the user: print on A4; an ordinary dark pen or soft pencil (2B) is fine, the boxes are small and match normal handwriting size; one shape per box, cells run **right to left**; sit on the solid baseline, alef reaches the dashed top line; connecting strokes end **at the small tick marks**, not the box edge; "بی‌نقطه" cells are written **without dots**; dot cells: write 1, 2, 3 dots exactly the way you always do, once for above a letter and once for below (a dash, a caret…); mark cells: write the mark at the size you write it on a letter. Latin: capitals and digits reach the top line, lowercase the second dashed line, g/p/y descend. Then one straight-on, evenly lit photo of each whole page, in page order. `fa-map.txt` next to the PDF lists every cell.

**2. Build from the photos** (all pages, in order):

```bash
$DYF make p1.jpg … p6.jpg --charset persian-latin --name "Khatt-e Man" -d work
```

The `--name` should be Latin letters (font family names with Persian text break
some installers); ask once if unclear. Read the build output:
- "had no ink" → that cell was skipped; list the forms and ask them to fill and re-shoot that page.
- "run past their edge" → stroke crossed the box; ask to rewrite smaller.
- "could not compose X: needs …" → a skeleton / dot sample / ء / madda cell was empty; ask for that cell.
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
- Vowel marks sit at a generic height above/below each letter (not tuned per letter); the preview image does not draw them yet - test them in a real app.
- Composed dots/hamza use the measured *typical* positions; a very unusual hand may want a hand-drawn override (label the shape directly, e.g. `ت/init`).
- گ is drawn, not derived (its second stroke is not a dot).
- Not tested on real photos of every pen type - a first build is a draft; iterate.

More: [references/research.md](references/research.md) (what the open-source Persian fonts taught the metrics).
