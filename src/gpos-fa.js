'use strict';
// Minimal OpenType writers: GPOS mark-to-base (so one drawn vowel mark sits on
// every letter) + GDEF glyph classes, and an SFNT table injector. opentype.js
// can write GSUB but not GPOS, so these are written by hand to the spec.

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; };
const i16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(Math.round(n)); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const cat = (...bs) => Buffer.concat(bs);

function coverage(gids) {
  return cat(u16(1), u16(gids.length), ...gids.map(u16));
}
const anchor = (x, y) => cat(u16(1), i16(x), i16(y));

/**
 * @param {Array<{gid:number,cls:number}>} marks  cls 0 = above, 1 = below (anchor at the mark's origin)
 * @param {Array<{gid:number,above:[number,number],below:[number,number]}>} bases
 */
function buildGpos(marks, bases) {
  marks = [...marks].sort((a, b) => a.gid - b.gid);
  bases = [...bases].sort((a, b) => a.gid - b.gid);
  const classCount = 2;
  // MarkArray: count, records (class, anchorOffset), anchors (all at 0,0)
  const markAnchor = anchor(0, 0);
  const markHead = 2 + marks.length * 4;
  const markArray = cat(u16(marks.length), ...marks.map((m) => cat(u16(m.cls), u16(markHead))), markAnchor);
  // BaseArray: count, records (classCount offsets each), anchors
  const baseHead = 2 + bases.length * classCount * 2;
  const anchors = [];
  let off = baseHead;
  const recs = bases.map((b) => {
    const row = [b.above, b.below].map((a) => { const o = off; anchors.push(anchor(a[0], a[1])); off += 6; return u16(o); });
    return cat(...row);
  });
  const baseArray = cat(u16(bases.length), ...recs, ...anchors);
  const mc = coverage(marks.map((m) => m.gid)), bc = coverage(bases.map((b) => b.gid));
  const subHead = 12;
  const subtable = cat(
    u16(1), u16(subHead), u16(subHead + mc.length), u16(classCount),
    u16(subHead + mc.length + bc.length), u16(subHead + mc.length + bc.length + markArray.length),
    mc, bc, markArray, baseArray
  );
  const lookup = cat(u16(4), u16(0), u16(1), u16(8), subtable); // type 4, flag 0, 1 subtable at +8
  const lookupList = cat(u16(1), u16(4), lookup);
  const feature = cat(u16(0), u16(1), u16(0));
  const featureList = cat(u16(1), Buffer.from('mark'), u16(8), feature);
  const langSys = cat(u16(0), u16(0xffff), u16(1), u16(0));
  const script = cat(u16(4), u16(0), langSys);
  const scriptList = cat(u16(2), Buffer.from('DFLT'), u16(14), Buffer.from('arab'), u16(14 + script.length), script, script);
  const hdr = 10;
  return cat(
    u16(1), u16(0), u16(hdr), u16(hdr + scriptList.length), u16(hdr + scriptList.length + featureList.length),
    scriptList, featureList, lookupList
  );
}

/** GDEF with only a GlyphClassDef (1 base, 3 mark). */
function buildGdef(classes) {
  const entries = [...classes.entries()].sort((a, b) => a[0] - b[0]);
  const ranges = [];
  for (const [gid, cls] of entries) {
    const last = ranges[ranges.length - 1];
    if (last && last.cls === cls && last.end + 1 === gid) last.end = gid;
    else ranges.push({ start: gid, end: gid, cls });
  }
  const classDef = cat(u16(2), u16(ranges.length), ...ranges.map((r) => cat(u16(r.start), u16(r.end), u16(r.cls))));
  return cat(u16(1), u16(0), u16(12), u16(0), u16(0), u16(0), classDef);
}

function checksum(buf) {
  let sum = 0;
  const padded = Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4)]);
  for (let i = 0; i < padded.length; i += 4) sum = (sum + padded.readUInt32BE(i)) >>> 0;
  return sum;
}

/** Add or replace tables in an SFNT buffer; returns a new valid font. */
function addTables(font, extra) {
  const n = font.readUInt16BE(4);
  const tables = new Map();
  for (let i = 0; i < n; i++) {
    const e = 12 + i * 16;
    const tag = font.toString('latin1', e, e + 4);
    const off = font.readUInt32BE(e + 8), len = font.readUInt32BE(e + 12);
    tables.set(tag, Buffer.from(font.subarray(off, off + len)));
  }
  for (const [tag, data] of Object.entries(extra)) tables.set(tag, data);
  const tags = [...tables.keys()].sort();
  const head = tables.get('head');
  if (head) head.writeUInt32BE(0, 8);
  const count = tags.length;
  let pow = 1, log = 0;
  while (pow * 2 <= count) { pow *= 2; log++; }
  const dir = cat(font.subarray(0, 4), u16(count), u16(pow * 16), u16(log), u16(count * 16 - pow * 16));
  let offset = 12 + count * 16;
  const entries = [], bodies = [];
  for (const tag of tags) {
    const data = tables.get(tag);
    entries.push(cat(Buffer.from(tag, 'latin1'), u32(checksum(data)), u32(offset), u32(data.length)));
    const pad = Buffer.alloc((4 - (data.length % 4)) % 4);
    bodies.push(data, pad);
    offset += data.length + pad.length;
  }
  const out = cat(dir, ...entries, ...bodies);
  if (head) {
    const adj = (0xb1b0afba - checksum(out)) >>> 0;
    const headOff = out.readUInt32BE(12 + tags.indexOf('head') * 16 + 8);
    out.writeUInt32BE(adj, headOff + 8);
  }
  return out;
}

module.exports = { buildGpos, buildGdef, addTables };
