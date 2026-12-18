/**
 * Just enough of a font reader to draw a QCF glyph without a browser: a
 * WOFF2 file unpacked (Node's own Brotli), and from it each glyph's outline,
 * its advance, the character that names it, and, in a colour font, the
 * layers it is painted in and their colours.
 *
 * Only what the site's page fonts use is read: TrueType outlines (glyf) in
 * WOFF2's transformed form or as stored, cmap formats 4 and 12, and COLR
 * version 0 with its CPAL palettes. Nothing here hints, shapes or kerns; a
 * QCF glyph is a whole printed word, set where the page sets it.
 */
'use strict';

const zlib = require('zlib');

const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep',
  'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF',
  'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat',
  'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd',
  'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/* A reader over a buffer, moving forward as it reads */
class Reader {
  constructor(buf, at = 0) { this.b = buf; this.o = at; }
  u8() { return this.b[this.o++]; }
  i8() { const v = this.b.readInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.b.readUInt16BE(this.o); this.o += 2; return v; }
  i16() { const v = this.b.readInt16BE(this.o); this.o += 2; return v; }
  u32() { const v = this.b.readUInt32BE(this.o); this.o += 4; return v; }
  /* WOFF2's variable-length integers */
  base128() {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const x = this.u8();
      if (i === 0 && x === 0x80) throw new Error('woff2: base128 with a leading zero');
      v = v * 128 + (x & 0x7f);
      if (!(x & 0x80)) return v;
    }
    throw new Error('woff2: base128 too long');
  }
  u255() {
    const c = this.u8();
    if (c === 253) return this.u16();
    if (c === 255) return this.u8() + 253;
    if (c === 254) return this.u8() + 506;
    return c;
  }
}

/* The tables of a WOFF2 file, each as its bytes, the transformed ones as WOFF2 stores them */
function unwoff2(buf) {
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not a woff2 file');
  const r = new Reader(buf, 12);
  const numTables = r.u16();
  r.o = 48;
  const dir = [];
  for (let i = 0; i < numTables; i++) {
    const flags = r.u8();
    const tag = (flags & 0x3f) === 0x3f ? buf.toString('latin1', r.o, (r.o += 4)) : KNOWN[flags & 0x3f];
    const version = flags >> 6;
    const origLength = r.base128();
    // glyf and loca are transformed at version 0; every other table at any version but 0
    const transformed = (tag === 'glyf' || tag === 'loca') ? version === 0 : version !== 0;
    const length = transformed ? r.base128() : origLength;
    dir.push({ tag, transformed, length });
  }
  const data = zlib.brotliDecompressSync(buf.subarray(r.o, r.o + buf.readUInt32BE(20)));
  const tables = {};
  let at = 0;
  for (const t of dir) {
    tables[t.tag] = { data: data.subarray(at, at + t.length), transformed: t.transformed };
    at += t.length;
  }
  return tables;
}

/* An outline kept compact (a parsed page holds a hundred-odd words of a few hundred points each):
   its points' x, y and on-curve flags in typed arrays, and where each contour ends */
function packed(contours) {
  const n = contours.reduce((k, c) => k + c.length, 0);
  const xs = new Int16Array(n), ys = new Int16Array(n), on = new Uint8Array(n), ends = new Uint16Array(contours.length);
  let i = 0;
  contours.forEach((c, k) => {
    for (const q of c) { xs[i] = q.x; ys[i] = q.y; on[i] = q.on ? 1 : 0; i++; }
    ends[k] = i;
  });
  return { xs, ys, on, ends };
}

function unpacked({ xs, ys, on, ends }) {
  const out = [];
  let start = 0;
  for (const e of ends) {
    const c = [];
    for (let i = start; i < e; i++) c.push({ x: xs[i], y: ys[i], on: on[i] === 1 });
    out.push(c);
    start = e;
  }
  return out;
}

/* A TrueType outline as contours of points, { x, y, on } */
function simpleGlyph(r, n) {
  const ends = [];
  for (let i = 0; i < n; i++) ends.push(r.u16());
  r.o += r.u16();                                   // instructions
  const count = n ? ends[n - 1] + 1 : 0;
  const flags = [];
  while (flags.length < count) {
    const f = r.u8();
    flags.push(f);
    if (f & 8) for (let k = r.u8(); k > 0; k--) flags.push(f);
  }
  const coord = (short, same) => {
    let v = 0;
    return flags.map((f) => {
      if (f & short) v += (f & same) ? r.u8() : -r.u8();
      else if (!(f & same)) v += r.i16();
      return v;
    });
  };
  const xs = coord(2, 16), ys = coord(4, 32);
  const contours = [];
  let start = 0;
  for (const e of ends) {
    const c = [];
    for (let i = start; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
    contours.push(c);
    start = e + 1;
  }
  return contours;
}

/* A composite's components: the glyph each draws and where, with any scale */
function readComponents(r) {
  const parts = [];
  let more = true, instructions = false;
  while (more) {
    const f = r.u16();
    const glyph = r.u16();
    let a, b;
    if (f & 1) { a = r.i16(); b = r.i16(); } else { a = r.i8(); b = r.i8(); }
    let m = [1, 0, 0, 1];
    const f2 = (v) => v / 16384;
    if (f & 8) { const s = f2(r.i16()); m = [s, 0, 0, s]; }
    else if (f & 0x40) { m = [f2(r.i16()), 0, 0, f2(r.i16())]; }
    else if (f & 0x80) { m = [f2(r.i16()), f2(r.i16()), f2(r.i16()), f2(r.i16())]; }
    // Offsets only: a component placed by matching points (args not XY) is not used by these fonts
    parts.push({ glyph, dx: (f & 2) ? a : 0, dy: (f & 2) ? b : 0, m });
    if (f & 0x100) instructions = true;
    more = !!(f & 0x20);
  }
  return { parts, instructions };
}

/* Every glyph from WOFF2's transformed glyf: seven streams read side by side */
function transformedGlyphs(buf) {
  const h = new Reader(buf);
  h.u16();
  const options = h.u16();
  const numGlyphs = h.u16();
  h.u16();                                          // indexFormat: loca is not needed here
  const sizes = [];
  for (let i = 0; i < 7; i++) sizes.push(h.u32());
  let at = h.o;
  const streams = sizes.map((s) => { const r = new Reader(buf, at); at += s; return r; });
  const [nContour, nPoints, flagS, glyphS, compS, bboxS, instrS] = streams;
  void options;
  bboxS.o += 4 * Math.floor((numGlyphs + 31) / 32);   // which glyphs carry a box: not needed, the box is measured

  const glyphs = [];
  for (let g = 0; g < numGlyphs; g++) {
    const n = nContour.i16();
    if (n === 0) { glyphs.push({ outline: packed([]) }); continue; }
    if (n === -1) {
      const { parts, instructions } = readComponents(compS);
      bboxS.o += 8;
      if (instructions) instrS.o += glyphS.u255();
      glyphs.push({ parts });
      continue;
    }
    const counts = [];
    let total = 0;
    for (let c = 0; c < n; c++) { const k = nPoints.u255(); counts.push(k); total += k; }
    let x = 0, y = 0;
    const pts = [];
    for (let i = 0; i < total; i++) {
      let flag = flagS.u8();
      const on = !(flag & 0x80);
      flag &= 0x7f;
      const sign = (bit, v) => (bit & 1 ? v : -v);
      let dx, dy;
      if (flag < 10) { dx = 0; dy = sign(flag, ((flag & 14) << 7) + glyphS.u8()); }
      else if (flag < 20) { dx = sign(flag, (((flag - 10) & 14) << 7) + glyphS.u8()); dy = 0; }
      else if (flag < 84) {
        const b0 = flag - 20, b1 = glyphS.u8();
        dx = sign(flag, 1 + (b0 & 0x30) + (b1 >> 4));
        dy = sign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f));
      } else if (flag < 120) {
        const b0 = flag - 84, b1 = glyphS.u8(), b2 = glyphS.u8();
        dx = sign(flag, 1 + (Math.floor(b0 / 12) << 8) + b1);
        dy = sign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + b2);
      } else if (flag < 124) {
        const b1 = glyphS.u8(), b2 = glyphS.u8(), b3 = glyphS.u8();
        dx = sign(flag, (b1 << 4) + (b2 >> 4));
        dy = sign(flag >> 1, ((b2 & 0x0f) << 8) + b3);
      } else {
        const b1 = glyphS.u8(), b2 = glyphS.u8(), b3 = glyphS.u8(), b4 = glyphS.u8();
        dx = sign(flag, (b1 << 8) + b2);
        dy = sign(flag >> 1, (b3 << 8) + b4);
      }
      x += dx; y += dy;
      pts.push({ x, y, on });
    }
    instrS.o += glyphS.u255();
    const contours = [];
    let start = 0;
    for (const k of counts) { contours.push(pts.slice(start, start + k)); start += k; }
    glyphs.push({ outline: packed(contours) });
  }
  return glyphs;
}

/* Every glyph from a glyf table as stored, found through loca */
function plainGlyphs(glyf, loca, numGlyphs, longLoca) {
  const off = (i) => (longLoca ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2);
  const glyphs = [];
  for (let g = 0; g < numGlyphs; g++) {
    const a = off(g), b = off(g + 1);
    if (a === b) { glyphs.push({ outline: packed([]) }); continue; }
    const r = new Reader(glyf, a);
    const n = r.i16();
    r.o += 8;
    glyphs.push(n >= 0 ? { outline: packed(simpleGlyph(r, n)) } : { parts: readComponents(r).parts });
  }
  return glyphs;
}

/* Character -> glyph, from the cmap's Unicode subtable */
function readCmap(buf) {
  const r = new Reader(buf);
  r.u16();
  const n = r.u16();
  let best = null;
  for (let i = 0; i < n; i++) {
    const platform = r.u16(), encoding = r.u16(), offset = r.u32();
    const format = buf.readUInt16BE(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode && (format === 12 || (format === 4 && (!best || best.format !== 12)))) best = { format, offset };
  }
  const map = new Map();
  if (!best) return map;
  const t = new Reader(buf, best.offset);
  if (best.format === 12) {
    t.o += 12;
    for (let k = t.u32(); k > 0; k--) {
      const start = t.u32(), end = t.u32(), g = t.u32();
      for (let c = start; c <= end; c++) map.set(c, g + c - start);
    }
    return map;
  }
  t.o += 6;
  const segs = t.u16() / 2;
  t.o += 6;
  const at = t.o;
  const field = (k, i) => buf.readUInt16BE(at + k * segs * 2 + (k > 0 ? 2 : 0) + i * 2);
  for (let i = 0; i < segs; i++) {
    const end = field(0, i), start = field(1, i), delta = field(2, i), rangeAt = at + 3 * segs * 2 + 2 + i * 2;
    const range = buf.readUInt16BE(rangeAt);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let g;
      if (!range) g = (c + delta) & 0xffff;
      else {
        g = buf.readUInt16BE(rangeAt + range + (c - start) * 2);
        if (g) g = (g + delta) & 0xffff;
      }
      if (g) map.set(c, g);
    }
  }
  return map;
}

/* Colour layers (COLR v0) and the palettes they are painted from (CPAL) */
function readColour(colr, cpal) {
  if (!colr || !cpal) return null;
  const c = new Reader(colr);
  c.u16();
  const nBase = c.u16(), baseAt = c.u32(), layerAt = c.u32();
  const layers = new Map();
  for (let i = 0; i < nBase; i++) {
    const r = new Reader(colr, baseAt + i * 6);
    const g = r.u16(), first = r.u16(), count = r.u16();
    const list = [];
    for (let k = 0; k < count; k++) {
      const l = new Reader(colr, layerAt + (first + k) * 4);
      list.push({ glyph: l.u16(), colour: l.u16() });
    }
    layers.set(g, list);
  }
  const p = new Reader(cpal);
  p.u16();
  const entries = p.u16(), count = p.u16();
  p.u16();
  const recordsAt = p.u32();
  const palettes = [];
  for (let i = 0; i < count; i++) {
    const first = p.u16();
    const pal = [];
    for (let k = 0; k < entries; k++) {
      const r = new Reader(cpal, recordsAt + (first + k) * 4);
      const b = r.u8(), g = r.u8(), rd = r.u8(), a = r.u8();
      pal.push({ r: rd, g, b, a });
    }
    palettes.push(pal);
  }
  return { layers, palettes };
}

/** A font read from a WOFF2 file's bytes. */
function readFont(buf) {
  const t = unwoff2(buf);
  const need = (tag) => { if (!t[tag]) throw new Error(`font has no ${tag} table`); return t[tag].data; };
  const head = need('head'), hhea = need('hhea'), maxp = need('maxp');
  const unitsPerEm = head.readUInt16BE(18);
  const longLoca = head.readInt16BE(50) === 1;
  const numGlyphs = maxp.readUInt16BE(4);
  const ascender = hhea.readInt16BE(4), descender = hhea.readInt16BE(6);
  const numMetrics = hhea.readUInt16BE(34);

  const glyphs = t.glyf.transformed
    ? transformedGlyphs(t.glyf.data)
    : plainGlyphs(t.glyf.data, need('loca'), numGlyphs, longLoca);

  // Advances come first in hmtx, transformed or not (a transform drops only side bearings)
  const hmtx = need('hmtx');
  const transformedHmtx = t.hmtx.transformed;
  const advance = (g) => {
    const i = Math.min(g, numMetrics - 1);
    return transformedHmtx ? hmtx.readUInt16BE(1 + i * 2) : hmtx.readUInt16BE(i * 4);
  };

  return {
    unitsPerEm, ascender, descender, numGlyphs,
    cmap: readCmap(need('cmap')),
    colour: readColour(t.COLR && t.COLR.data, t.CPAL && t.CPAL.data),
    advance,
    /** A glyph's contours, composites resolved, each point { x, y, on } */
    contours(g, depth = 0) {
      const glyph = glyphs[g];
      if (!glyph) return [];
      if (!glyph.parts) return unpacked(glyph.outline);
      if (depth > 8) return [];
      const out = [];
      for (const p of glyph.parts) {
        const [a, b, c, d] = p.m;
        for (const contour of this.contours(p.glyph, depth + 1)) {
          out.push(contour.map((q) => ({ x: a * q.x + c * q.y + p.dx, y: b * q.x + d * q.y + p.dy, on: q.on })));
        }
      }
      return out;
    },
  };
}

/* A contour as SVG path data, in font units turned upright (y down) and moved by (x, y) */
function pathData(contours, ox, oy, scale) {
  const f = (v) => Math.round(v * 10) / 10;
  const P = (q) => `${f(ox + q.x * scale)} ${f(oy - q.y * scale)}`;
  let d = '';
  for (const c of contours) {
    if (!c.length) continue;
    // Start on a point that is on the curve, or midway between two that are not
    let s = c.findIndex((q) => q.on);
    let start;
    if (s < 0) { start = { x: (c[0].x + c[c.length - 1].x) / 2, y: (c[0].y + c[c.length - 1].y) / 2, on: true }; s = 0; }
    else { start = c[s]; s += 1; }
    d += `M${P(start)}`;
    let ctrl = null;
    for (let i = 0; i < c.length; i++) {
      const q = c[(s + i) % c.length];
      if (q === start) continue;
      if (q.on) {
        d += ctrl ? `Q${P(ctrl)} ${P(q)}` : `L${P(q)}`;
        ctrl = null;
      } else {
        if (ctrl) {
          const mid = { x: (ctrl.x + q.x) / 2, y: (ctrl.y + q.y) / 2 };
          d += `Q${P(ctrl)} ${P(mid)}`;
        }
        ctrl = q;
      }
    }
    d += ctrl ? `Q${P(ctrl)} ${P(start)}Z` : 'Z';
  }
  return d;
}

/* The bounds of contours, from their points (an off-curve point bounds its curve) */
function bounds(contours) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const q of c) {
    if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
  }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

module.exports = { readFont, pathData, bounds };
