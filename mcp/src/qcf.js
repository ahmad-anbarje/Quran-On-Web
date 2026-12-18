/**
 * The mushaf's own type, to draw an ayah away from the site as the reader
 * draws it: each word a QCF v4 glyph in its page's font, and the ayah closed
 * by the Tajweed edition's coloured medallion from fonts/tjb/, as mushaf.js
 * sets them in v4.
 *
 * Two ways to have it:
 *
 *   qcf(q, s, a)        the glyphs and the fonts they need, for a client that
 *                       draws text itself (a canvas, an app, a page)
 *   /mcp/files/ayah-2-255.svg, ayah-2-255-257.svg
 *                       the ayahs already drawn, as outlines read from those
 *                       same font files: a picture that needs no font, opens
 *                       anywhere, and scales to any size
 *
 * The picture sets the ayahs as the reader sets a short line (.m-short): the
 * words centred with a 0.32em gap, the two parts of a split word 0.04em
 * apart, lines 1.92em apart and broken at the page's own measure, 16.75em.
 */
'use strict';

const fs = require('fs');
const { readFont, pathData, bounds } = require('./font');

const EDITION = 'QCF v4, the Madinah Mushaf (1441 printing), King Fahd Complex';
const WORD_GAP = 0.32;        // .m-short's gap between words
const SPLIT_GAP = 0.04;       // mushaf.js WORD_GAP, inside a word drawn as two glyphs
const LINE = 1.92;            // --m-line-ratio
const MEASURE = 16.75;        // mushaf-v4.json fit.body.v4: the page's line, in ems
const PAD = 0.2;
/* The reader's dark pages tint the medallion through this matrix (index.html, #medal-dark) */
const DARK_MEDAL = '-5.2060 14.5816 -10.2292 0 1 -5.0900 12.1604 -7.9539 0 1 -5.0612 10.9592 -6.7755 0 1 0 0 0 1 0';
const INK = { light: '#000000', dark: '#e3e7eb' };

const fontUrl = (q, edition, p) => `${q.SITE}/fonts/${edition}/p${p}.woff2`;

/** The glyphs of one ayah and the fonts that draw them, as JSON for a client. */
function qcf(q, s, a) {
  // The Madinah Mushaf ends every page on an ayah's end, so an ayah is on one page and in one font
  const [[p, glyphs]] = q.mushaf(s)[a - 1];
  const end = q.mushafEnd(s, a);
  return {
    page: p,
    font: fontUrl(q, 'v4', p),
    // Right to left, one glyph a word; a space inside a word is the small gap between its two parts
    words: glyphs.filter((g) => !end || g !== end.plain),
    end: end && (end.medal
      ? { glyph: end.medal, font: fontUrl(q, 'tjb', p), colour: true, plain: end.plain }
      : { glyph: end.plain, font: fontUrl(q, 'v4', p) }),
  };
}

/* What a client needs to know to draw qcf() as the site does, said once an answer */
const HOW = 'Draw "words" right to left in "font", the ayah\'s page font (QCF v4: one glyph a word, private-use ' +
  'codepoints that mean nothing in any other font), 0.32em apart; a space inside a word is a gap of 0.04em. ' +
  '"end" closes the ayah: the site and app draw its coloured medallion (a COLR colour font) from end.font; ' +
  'end.plain is the same number in the page font, for a renderer without colour fonts. ' +
  '"image" is the ayahs already drawn this way, an SVG that needs no font.';

/** The picture's address for an ayah or a run. */
function imageUrl(q, s, from, to) {
  return `${q.SITE}/mcp/files/ayah-${s}-${from}${to && to !== from ? '-' + to : ''}.svg`;
}

/* The page fonts read so far, the least recently used dropped first: a parsed page is a few hundred KB */
function fontCache(q, max = 40) {
  const kept = new Map();
  return (edition, p) => {
    const key = `${edition}/${p}`;
    if (kept.has(key)) { const f = kept.get(key); kept.delete(key); kept.set(key, f); return f; }
    const file = q.fontFile(edition, p);
    const f = fs.existsSync(file) ? readFont(fs.readFileSync(file)) : null;
    kept.set(key, f);
    if (kept.size > max) kept.delete(kept.keys().next().value);
    return f;
  };
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const hex = (v) => (v.startsWith('#') ? v : '#' + v).toLowerCase();
const rgba = (c) => (c.a === 255 ? `rgb(${c.r},${c.g},${c.b})` : `rgba(${c.r},${c.g},${c.b},${+(c.a / 255).toFixed(3)})`);

/**
 * The picture's choices from a query string, or the reason one is refused.
 * theme light|dark, color and background as hex, size in pixels an em,
 * width the measure in ems.
 */
function imageOptions(params) {
  const theme = params.get('theme') || 'light';
  if (theme !== 'light' && theme !== 'dark') return { error: 'theme is light or dark' };
  const color = params.get('color');
  const background = params.get('background');
  if (color && !HEX.test(color)) return { error: 'color is a hex colour, e.g. 1a1a1a' };
  if (background && !HEX.test(background)) return { error: 'background is a hex colour, e.g. fffdf7' };
  const size = params.has('size') ? Number(params.get('size')) : 64;
  if (!(size >= 8 && size <= 400)) return { error: 'size is 8-400 pixels an em' };
  const width = params.has('width') ? Number(params.get('width')) : MEASURE;
  if (!(width >= 4 && width <= 200)) return { error: 'width is 4-200 ems' };
  return { theme, color: color ? hex(color) : INK[theme], background: background ? hex(background) : null, size, width };
}

/**
 * Ayahs `from` to `to` of a surah as an SVG, every glyph an outline from the
 * site's own fonts. Null if a font it needs is not on disk.
 */
function renderSvg(q, fonts, s, from, to, opt) {
  const em = opt.size;
  /* What is set, in order, right to left: words (one or two glyphs) and medallions */
  const items = [];
  for (let a = from; a <= to; a++) {
    const d = qcf(q, s, a);
    const font = fonts('v4', d.page);
    if (!font) return null;
    for (const w of d.words) items.push({ font, glyphs: w.split(' '), medal: false });
    if (d.end) {
      const medal = !!d.end.colour;
      const endFont = medal ? fonts('tjb', d.page) : font;
      if (!endFont) return null;
      items.push({ font: endFont, glyphs: [d.end.glyph], medal });
    }
  }
  /* Each item's glyphs and width, in ems */
  for (const it of items) {
    it.ids = it.glyphs.map((g) => it.font.cmap.get(g.codePointAt(0)));
    if (it.ids.some((g) => g === undefined)) return null;
    it.w = it.ids.reduce((n, g) => n + it.font.advance(g) / it.font.unitsPerEm, 0) + SPLIT_GAP * (it.ids.length - 1);
  }
  /* Lines, as many items as the measure holds */
  const lines = [];
  let line = [], width = 0;
  for (const it of items) {
    const add = (line.length ? WORD_GAP : 0) + it.w;
    if (line.length && width + add > opt.width) { lines.push({ items: line, width }); line = []; width = 0; }
    width += (line.length ? WORD_GAP : 0) + it.w;
    line.push(it);
  }
  if (line.length) lines.push({ items: line, width });
  const widest = Math.max(...lines.map((l) => l.width));

  /* Placed: each line centred on the widest, right to left, baselines LINE apart */
  const ink = [], medals = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  lines.forEach((l, i) => {
    let x = (widest + l.width) / 2 * em;          // the right edge of the line, in pixels
    const base = i * LINE * em;
    for (const it of l.items) {
      for (let k = 0; k < it.ids.length; k++) {
        const f = it.font, g = it.ids[k], scale = em / f.unitsPerEm;
        x -= f.advance(g) * scale;
        const layers = it.medal && f.colour && f.colour.layers.get(g);
        for (const part of layers || [{ glyph: g, colour: 0xffff }]) {
          const c = f.contours(part.glyph);
          const b = bounds(c);
          if (!b) continue;
          x0 = Math.min(x0, x + b.x0 * scale); x1 = Math.max(x1, x + b.x1 * scale);
          y0 = Math.min(y0, base - b.y1 * scale); y1 = Math.max(y1, base - b.y0 * scale);
          const d = pathData(c, x, base, scale);
          const fill = part.colour === 0xffff ? null : rgba(f.colour.palettes[0][part.colour]);
          (it.medal ? medals : ink).push(fill ? `<path fill="${fill}" d="${d}"/>` : `<path d="${d}"/>`);
        }
        if (k < it.ids.length - 1) x -= SPLIT_GAP * em;
      }
      x -= WORD_GAP * em;
    }
  });
  if (x0 === Infinity) return null;
  const pad = PAD * em;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0);
  const r = (v) => Math.round(v * 100) / 100;
  const dark = opt.theme === 'dark';
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${r(x0)} ${r(y0)} ${W} ${H}" role="img">`,
    `<title>${q.surah(s).name} ${from === to ? from : `${from}-${to}`}</title>`,
    // The Arabic as text too, for whoever reads the picture rather than looks at it
    `<desc>${escapeXml(range(from, to).map((a) => q.ayahText(s, a)).join(' '))} — ${EDITION}; ${q.ayahLink(s, from)}</desc>`,
  ];
  if (dark) out.push(`<defs><filter id="m" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${DARK_MEDAL}"/></filter></defs>`);
  if (opt.background) out.push(`<rect x="${r(x0)}" y="${r(y0)}" width="${W}" height="${H}" fill="${opt.background}"/>`);
  out.push(`<g fill="${opt.color}">${ink.join('')}</g>`);
  if (medals.length) out.push(`<g fill="${opt.color}"${dark ? ' filter="url(#m)"' : ''}>${medals.join('')}</g>`);
  out.push('</svg>');
  return out.join('\n');
}

function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }

function escapeXml(t) { return String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]); }

module.exports = { qcf, HOW, EDITION, imageUrl, imageOptions, fontCache, renderSvg };
