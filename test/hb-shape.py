import sys, uharfbuzz as hb
blob = hb.Blob.from_file_path(sys.argv[1]); face = hb.Face(blob); font = hb.Font(face)
buf = hb.Buffer(); buf.add_str(sys.argv[2]); buf.guess_segment_properties()
hb.shape(font, buf, {})
out = []
for i, p in zip(buf.glyph_infos, buf.glyph_positions):
    n = font.glyph_to_string(i.codepoint)
    out.append(n if len(sys.argv) < 4 else f"{n}@{p.x_offset},{p.y_offset}+{p.x_advance}")
print(' '.join(out))
