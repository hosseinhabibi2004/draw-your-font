import sys, uharfbuzz as hb
blob = hb.Blob.from_file_path(sys.argv[1]); face = hb.Face(blob); font = hb.Font(face)
buf = hb.Buffer(); buf.add_str(sys.argv[2]); buf.guess_segment_properties()
hb.shape(font, buf, {})
print(' '.join(font.glyph_to_string(i.codepoint) for i in buf.glyph_infos))
