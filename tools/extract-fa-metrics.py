#!/usr/bin/env python3
"""Derive Persian glyph-proportion statistics from open-source (OFL) Persian fonts.

Reads fonts, applies their own GSUB init/medi/fina single substitutions to find
each letter's four contextual forms, measures ink bounds relative to the
baseline (y=0), normalises by the isolated alef height, and writes the median
across fonts. Only numbers are kept - no outlines are copied.

usage: extract-fa-metrics.py out.json font1.ttf font2.ttf ...
"""
import json, statistics, sys
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen

LETTERS = "ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهويپچژکگی"
RIGHT_ONLY = set("اآأإدذرزژوؤةء")  # cannot join to the following (left) letter

def forms_for(font):
    gsub = font['GSUB'].table
    maps = {'init': {}, 'medi': {}, 'fina': {}}
    for fr in gsub.FeatureList.FeatureRecord:
        if fr.FeatureTag not in maps:
            continue
        for li in fr.Feature.LookupListIndex:
            for st in gsub.LookupList.Lookup[li].SubTable:
                st = getattr(st, 'ExtSubTable', st)
                m = getattr(st, 'mapping', None)
                if m:
                    maps[fr.FeatureTag].update(m)
    return maps

def measure(path):
    f = TTFont(path)
    cmap, gs, maps = f.getBestCmap(), f.getGlyphSet(), forms_for(f)
    def bounds(g):
        bp = BoundsPen(gs); gs[g].draw(bp)
        return bp.bounds, f['hmtx'][g][0]
    ah = bounds(cmap[0x627])[0]
    unit = ah[3] - 0.0
    out = {'_alef_h': unit, '_upm': f['head'].unitsPerEm}
    for ch in LETTERS:
        base = cmap.get(ord(ch))
        if not base: continue
        for form, g in (('isol', base), ('init', maps['init'].get(base)),
                        ('medi', maps['medi'].get(base)), ('fina', maps['fina'].get(base))):
            if g and g in gs:
                b, adv = bounds(g)
                if b: out[ch + '/' + form] = [b[0]/unit, b[1]/unit, b[2]/unit, b[3]/unit, adv/unit]
    return out

if __name__ == '__main__':
    res = []
    for p in sys.argv[2:]:
        try: res.append(measure(p)); print('ok', p, file=sys.stderr)
        except Exception as e: print('skip', p, e, file=sys.stderr)
    keys = sorted({k for r in res for k in r if not k.startswith('_')})
    med = {}
    for k in keys:
        rows = [r[k] for r in res if k in r]
        med[k] = [round(statistics.median(c), 3) for c in zip(*rows)] + [len(rows)]
    json.dump({'unit': 'alef-height', 'fields': ['xMin','yMin','xMax','yMax','advance','n_fonts'],
               'forms': med}, open(sys.argv[1], 'w'), ensure_ascii=False, indent=1)
