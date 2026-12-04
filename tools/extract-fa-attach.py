#!/usr/bin/env python3
"""Measure where dots / hamza / madda sit relative to the dotless body in
open-source Persian fonts. Output is numbers only (alef-height units), medians
across fonts: for each target form, the extra-ink group's centre relative to
the body bbox.

usage: extract-fa-attach.py out.json font1.ttf font2.ttf ...
"""
import json, statistics, sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen

# target letter -> (expected extras: kind, count)
TARGETS = {
 'ب':('dot',1),'پ':('dot',3),'ت':('dot',2),'ث':('dot',3),'ن':('dot',1),'ی':('dot',2),
 'ج':('dot',1),'چ':('dot',3),'خ':('dot',1),'ذ':('dot',1),'ز':('dot',1),'ژ':('dot',3),
 'ش':('dot',3),'ض':('dot',1),'ظ':('dot',1),'غ':('dot',1),'ف':('dot',1),'ق':('dot',2),
 'ة':('dot',2),'آ':('mark',1),'أ':('mark',1),'إ':('mark',1),'ؤ':('mark',1),'ئ':('mark',1),'ۀ':('mark',1),
}

def contours(font, gname):
    gs = font.getGlyphSet(); pen = DecomposingRecordingPen(gs); gs[gname].draw(pen)
    cs, cur = [], None
    for op, args in pen.value:
        if op == 'moveTo': cur = [args[0]]
        elif op in ('lineTo','curveTo','qCurveTo'): cur += [p for p in args if p is not None]
        elif op in ('closePath','endPath'):
            if cur: cs.append(cur); cur = None
    return cs

def area(pts):
    return sum(pts[i][0]*pts[(i+1)%len(pts)][1]-pts[(i+1)%len(pts)][0]*pts[i][1] for i in range(len(pts)))/2
def bbox(pts):
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]; return min(xs),min(ys),max(xs),max(ys)

def forms(font, ch):
    cmap = font.getBestCmap(); base = cmap.get(ord(ch))
    if not base: return {}
    maps = {'init':{}, 'medi':{}, 'fina':{}}
    for fr in font['GSUB'].table.FeatureList.FeatureRecord:
        if fr.FeatureTag in maps:
            for li in fr.Feature.LookupListIndex:
                for st in font['GSUB'].table.LookupList.Lookup[li].SubTable:
                    st = getattr(st,'ExtSubTable',st); m = getattr(st,'mapping',None)
                    if m: maps[fr.FeatureTag].update(m)
    out = {'isol': base}
    for f in maps:
        if base in maps[f]: out[f] = maps[f][base]
    return out

def measure(path):
    font = TTFont(path); cmap = font.getBestCmap(); gs = font.getGlyphSet()
    bp = BoundsPen(gs); gs[cmap[0x627]].draw(bp); unit = bp.bounds[3]
    res = {}
    hamza = cmap.get(0x621)
    if hamza:
        bp = BoundsPen(gs); gs[hamza].draw(bp); b = bp.bounds
        res['_hamza_letter'] = [(b[2]-b[0])/unit, (b[3]-b[1])/unit]
    for ch,(kind,n) in TARGETS.items():
        for form, g in forms(font, ch).items():
            cs = contours(font, g)
            if len(cs) < 2: continue
            main = max(cs, key=lambda c: abs(area(c)))
            sgn = 1 if area(main) > 0 else -1
            def small(c):
                b = bbox(c); return (b[2]-b[0]) < 0.45*unit and (b[3]-b[1]) < 0.45*unit
            extras = [c for c in cs if c is not main and area(c)*sgn > 0 and small(c)]
            body = [c for c in cs if c not in extras]
            if not extras or not body: continue
            allb = [bbox(c) for c in body]
            bx0=min(b[0] for b in allb); by0=min(b[1] for b in allb); bx1=max(b[2] for b in allb); by1=max(b[3] for b in allb)
            eb = [bbox(c) for c in extras]
            ex0=min(b[0] for b in eb); ey0=min(b[1] for b in eb); ex1=max(b[2] for b in eb); ey1=max(b[3] for b in eb)
            cx=(ex0+ex1)/2; cy=(ey0+ey1)/2
            centres=[((b[0]+b[2])/2,(b[1]+b[3])/2) for b in eb]
            pts=sorted([((x-cx)/unit,(y-cy)/unit) for x,y in centres], key=lambda p:(-round(p[1],2),p[0]))
            res[f'{ch}/{form}'] = {
              'n': len(extras), 'fx': (cx-bx0)/max(1,bx1-bx0),
              'dyTop': (cy-by1)/unit, 'dyBot': (cy-by0)/unit, 'fy': (cy-by0)/max(1,by1-by0),
              'w': (ex1-ex0)/unit, 'h': (ey1-ey0)/unit,
              'bodyW': (bx1-bx0)/unit, 'bodyH': (by1-by0)/unit,
              'pts': pts,
            }
    return res

if __name__ == '__main__':
    runs = []
    for p in sys.argv[2:]:
        try: runs.append(measure(p)); print('ok', p, file=sys.stderr)
        except Exception as e: print('skip', p, repr(e), file=sys.stderr)
    keys = sorted({k for r in runs for k in r})
    out = {}
    for k in keys:
        rows = [r[k] for r in runs if k in r]
        if isinstance(rows[0], list):
            out[k] = [round(statistics.median(c),3) for c in zip(*rows)]
        else:
            ent = {f: round(statistics.median(r[f] for r in rows),3) for f in rows[0] if f != 'pts'}
            same = [r['pts'] for r in rows if len(r['pts']) == len(rows[0]['pts'])]
            ent['pts'] = [[round(statistics.median(p[i][j] for p in same),3) for j in (0,1)] for i in range(len(rows[0]['pts']))]
            ent['fonts'] = len(rows); out[k] = ent
    json.dump(out, open(sys.argv[1],'w'), ensure_ascii=False, indent=1)
