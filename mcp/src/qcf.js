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
function imageUrl(q, s, from, to, query = '') {
  return `${q.SITE}/mcp/files/ayah-${s}-${from}${to && to !== from ? '-' + to : ''}.svg${query}`;
}

/* The page fonts read so far, the least recently used dropped first: a parsed page is a few hundred KB */
function fontCache(q, max = 12) {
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
/* A few CSS names, each turned into its hex: nothing but these words and hex reaches the SVG */
const NAMES = {
  white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', navy: '#000080',
  teal: '#008080', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', purple: '#800080',
  orange: '#ffa500', yellow: '#ffff00', gold: '#ffd700', brown: '#a52a2a', beige: '#f5f5dc', ivory: '#fffff0',
};
const hex = (v) => (v.startsWith('#') ? v : '#' + v).toLowerCase();
const rgba = (c) => (c.a === 255 ? `rgb(${c.r},${c.g},${c.b})` : `rgba(${c.r},${c.g},${c.b},${+(c.a / 255).toFixed(3)})`);

/** A colour as asked for (hex, with or without #, or one of NAMES), as hex; null if it is neither. */
function parseColour(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (NAMES[t]) return NAMES[t];
  return HEX.test(t) ? hex(t) : null;
}

/* sRGB channels 0-255 of a hex colour */
function channels(h) {
  let x = h.slice(1);
  if (x.length === 3) x = x.replace(/./g, (c) => c + c);
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
}
/* WCAG relative luminance, and the contrast of two colours (1-21) */
function luminance(h) {
  const [r, g, b] = channels(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** Of the candidates, the one that reads best on `bg`. */
function readableOn(bg, candidates) {
  return candidates.reduce((best, c) => (contrast(c, bg) > contrast(best, bg) ? c : best));
}
/* A colour moved toward white by t (0-1), as hex */
function tint(h, t) {
  return '#' + channels(h).map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('');
}

const MAX_WEIGHT = 3;
const WEIGHT_EM = 0.004;      // one step of weight: a stroke this wide, in ems; even at 3 no mark touches its letter (test/qcf.test.js)

/* The choices a picture takes, in the order its address gives them: one look, one address */
const IMAGE_KEYS = ['theme', 'color', 'background', 'marker_color', 'number_color', 'weight', 'size', 'width'];

/**
 * The picture's choices from a query string, or the reason one is refused.
 * theme light|dark; color (the words), background, marker_color and
 * number_color (the ayah's medallion and the number in it) as hex or a CSS
 * name; weight 0-3, a thicker pen for the words; size in pixels an em; width
 * the measure in ems. With a background and no color, the words take the
 * mushaf ink (light or dark) that reads best on it.
 */
function imageOptions(params, ink = INK) {
  const theme = params.get('theme') || 'light';
  if (theme !== 'light' && theme !== 'dark') return { error: 'theme is light or dark' };
  const colours = {};
  for (const k of ['color', 'background', 'marker_color', 'number_color']) {
    const v = params.get(k);
    if (v === null || v === '') { colours[k] = null; continue; }
    if (k === 'background' && v.trim().toLowerCase() === 'transparent') { colours[k] = null; continue; }
    const c = parseColour(v);
    if (!c) return { error: `${k} is a hex colour, e.g. 1a1a1a, or a colour name such as white` };
    colours[k] = c;
  }
  const size = params.has('size') ? Number(params.get('size')) : 64;
  if (!(size >= 8 && size <= 400)) return { error: 'size is 8-400 pixels an em' };
  const width = params.has('width') ? Number(params.get('width')) : MEASURE;
  if (!(width >= 4 && width <= 200)) return { error: 'width is 4-200 ems' };
  const weight = params.has('weight') ? Number(params.get('weight')) : 0;
  if (!(weight >= 0 && weight <= MAX_WEIGHT)) return { error: `weight is 0-${MAX_WEIGHT} (0, the mushaf's own pen)` };
  const background = colours.background;
  const color = colours.color || (background ? readableOn(background, [ink.light, ink.dark]) : ink[theme]);
  return { theme, color, background, marker: colours.marker_color, number: colours.number_color, weight, size, width };
}

/** The query string that asks for these choices, only those that differ from the default, always in one order. */
function imageQuery(choices) {
  const p = new URLSearchParams();
  for (const k of IMAGE_KEYS) {
    const v = choices[k];
    if (v === undefined || v === null || v === '') continue;
    if (k === 'theme' && v === 'light') continue;
    if (k === 'weight' && Number(v) === 0) continue;
    const c = ['color', 'background', 'marker_color', 'number_color'].includes(k) && parseColour(String(v));
    p.set(k, c ? c.slice(1) : String(v));
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

/*
 * The medallion's palette (CPAL 0, the same in every page's font): 0 its
 * outline, 1 the ornament, 2 the disc, 3 the number. Asked for a marker
 * colour, the outline takes it and the ornament and disc take lighter tints
 * of it, so the disc stays light behind the number; the number takes the
 * colour asked for, or the darker or lighter ink that reads on the disc.
 */
function medalPalette(base, opt) {
  const pal = base.map(rgba);
  if (opt.marker) {
    pal[0] = opt.marker;
    pal[1] = tint(opt.marker, 0.45);
    pal[2] = tint(opt.marker, 0.88);
  }
  if (opt.number) pal[3] = opt.number;
  else if (opt.marker) pal[3] = readableOn(pal[2], ['#000000', '#ffffff']);
  return pal;
}

/* The words' pen: a stroke in their own colour, round at every join, so a thicker letter keeps its shape */
function pen(opt) {
  if (!opt.weight) return '';
  const w = Math.round(opt.weight * WEIGHT_EM * opt.size * 100) / 100;
  return ` stroke="${opt.color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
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

  /* The medallion's colours, as asked for or as the font paints them */
  const palettes = new Map();
  const palette = (f) => { if (!palettes.has(f)) palettes.set(f, medalPalette(f.colour.palettes[0], opt)); return palettes.get(f); };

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
          const fill = part.colour === 0xffff ? null : (it.medal ? palette(f) : f.colour.palettes[0].map(rgba))[part.colour];
          (it.medal ? medals : ink).push(fill ? `<path fill="${fill}" d="${d}"/>` : `<path d="${d}"/>`);
        }
        if (k < it.ids.length - 1) x -= SPLIT_GAP * em;
      }
      x -= WORD_GAP * em;
    }
  });
  if (x0 === Infinity) return null;
  const pad = PAD * em + (opt.weight ? opt.weight * WEIGHT_EM * em / 2 : 0);
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0);
  const r = (v) => Math.round(v * 100) / 100;
  // The reader's dark tint is for its own blues; a medallion given its own colours is drawn as given
  const dark = opt.theme === 'dark' && !opt.marker && !opt.number;
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${r(x0)} ${r(y0)} ${W} ${H}" role="img">`,
    `<title>${q.surah(s).name} ${from === to ? from : `${from}-${to}`}</title>`,
    // The Arabic as text too, for whoever reads the picture rather than looks at it
    `<desc>${escapeXml(range(from, to).map((a) => q.ayahText(s, a)).join(' '))} — ${EDITION}; ${q.readerLink(s, from)}</desc>`,
  ];
  if (dark) out.push(`<defs><filter id="m" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${DARK_MEDAL}"/></filter></defs>`);
  if (opt.background) out.push(`<rect x="${r(x0)}" y="${r(y0)}" width="${W}" height="${H}" fill="${opt.background}"/>`);
  out.push(`<g fill="${opt.color}"${pen(opt)}>${ink.join('')}</g>`);
  if (medals.length) out.push(`<g fill="${opt.color}"${dark ? ' filter="url(#m)"' : ''}>${medals.join('')}</g>`);
  out.push('</svg>');
  return out.join('\n');
}

/* The surah's name as the mushaf heads it, from the site's ornamental face (mushaf.js surahTitle):
   the word سورة at U+E000, and each name at U+E000 + its number read as hex (13 -> E013) */
const NAME_INK = { light: '#1a6fa3', dark: '#c9a84c' };   // the site's heading colours, --primary and --gold
const NAME_GAP = 0.1;                                      // .ph-surah .sn
const nameGlyph = (s) => 0xE000 + parseInt(String(s).padStart(3, '0'), 16);

/** The surah name picture's address. */
function surahImageUrl(q, s, query = '') { return `${q.SITE}/mcp/files/surah-name-${s}.svg${query}`; }

/**
 * "سورة" and the surah's name in the mushaf's ornamental face, as an SVG of
 * outlines. The same choices as an ayah's picture, but for the medallion's.
 * Null if the face is not on disk or lacks the name.
 */
function renderSurahName(q, font, s, opt) {
  if (!font) return null;
  const em = opt.size;
  const scale = em / font.unitsPerEm;
  const ids = [0xE000, nameGlyph(s)].map((c) => font.cmap.get(c));
  if (ids.some((g) => g === undefined)) return null;
  const paths = [];
  let x = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  ids.forEach((g, i) => {                         // right to left: the word, then the name
    x -= font.advance(g) * scale;
    const c = font.contours(g);
    const b = bounds(c);
    if (b) {
      x0 = Math.min(x0, x + b.x0 * scale); x1 = Math.max(x1, x + b.x1 * scale);
      y0 = Math.min(y0, -b.y1 * scale); y1 = Math.max(y1, -b.y0 * scale);
      paths.push(`<path d="${pathData(c, x, 0, scale)}"/>`);
    }
    if (i === 0) x -= NAME_GAP * em;
  });
  if (x0 === Infinity) return null;
  const pad = PAD * em + (opt.weight ? opt.weight * WEIGHT_EM * em / 2 : 0);
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0);
  const r = (v) => Math.round(v * 100) / 100;
  const info = q.surah(s);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${r(x0)} ${r(y0)} ${W} ${H}" role="img">`,
    `<title>${escapeXml(`سورة ${info.name}`)}</title>`,
    `<desc>${escapeXml(`سورة ${info.name} · Surah ${info.en} (${s}), in the mushaf's surah-heading face; ${q.link(s)}`)}</desc>`,
    ...(opt.background ? [`<rect x="${r(x0)}" y="${r(y0)}" width="${W}" height="${H}" fill="${opt.background}"/>`] : []),
    `<g fill="${opt.color}"${pen(opt)}>${paths.join('')}</g>`,
    '</svg>',
  ].join('\n');
}

function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }

function escapeXml(t) { return String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]); }

module.exports = {
  qcf, HOW, EDITION, imageUrl, imageOptions, imageQuery, fontCache, renderSvg,
  surahImageUrl, renderSurahName, NAME_INK, parseColour, contrast, MAX_WEIGHT,
};
