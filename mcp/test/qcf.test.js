/**
 * The mushaf's own type away from the site (qcf.js, font.js): the glyphs an
 * ayah is given in, the fonts that draw them, and the picture drawn from those
 * same files. Needs nothing installed: only the repository's data and fonts.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const quran = require('../src/quran');
const { readFont } = require('../src/font');
const { qcf, imageOptions, imageQuery, fontCache, renderSvg, imageUrl, renderSurahName, surahImageUrl, NAME_INK, contrast } = require('../src/qcf');
const { serveFile } = require('../src/files');
const { fill, grow, pieces } = require('./raster');

const root = path.join(__dirname, '..', '..');
const q = quran.open(root);
const opts = (s = '') => imageOptions(new URLSearchParams(s));

test('every ayah is on one page, closed by the medallion the reader draws, every glyph in its font', () => {
  const fonts = fontCache(q, 2);
  let n = 0;
  for (const s of q.surahs) {
    for (let a = 1; a <= s.v; a++) {
      const d = qcf(q, s.id, a);
      assert.strictEqual(d.page, q.page(s.id, a), `${s.id}:${a} page`);
      assert.strictEqual(d.font, `${q.SITE}/fonts/v4/p${d.page}.woff2`);
      assert.ok(d.words.length > 0, `${s.id}:${a} has words`);
      assert.ok(d.end && d.end.colour, `${s.id}:${a} has a medallion`);
      assert.strictEqual(d.end.font, `${q.SITE}/fonts/tjb/p${d.page}.woff2`);
      // The plain number is the ayah's last glyph in the mushaf data, the one the medallion stands for
      const pieces = q.mushaf(s.id)[a - 1];
      assert.strictEqual(pieces.length, 1, `${s.id}:${a} on one page`);
      assert.strictEqual(pieces[0][1][pieces[0][1].length - 1], d.end.plain);
      const v4 = fonts('v4', d.page), tjb = fonts('tjb', d.page);
      for (const w of d.words) for (const g of w.split(' ')) assert.ok(v4.cmap.has(g.codePointAt(0)), `${s.id}:${a} word in v4/p${d.page}`);
      assert.ok(v4.cmap.has(d.end.plain.codePointAt(0)), `${s.id}:${a} plain number in v4/p${d.page}`);
      const medal = tjb.cmap.get(d.end.glyph.codePointAt(0));
      assert.ok(medal !== undefined, `${s.id}:${a} medallion in tjb/p${d.page}`);
      assert.ok(tjb.colour.layers.get(medal).length > 1, `${s.id}:${a} medallion is painted in layers`);
      n++;
    }
  }
  assert.strictEqual(n, 6236);
});

test('reads a page font: its scale, its glyphs and their outlines', () => {
  const f = readFont(fs.readFileSync(path.join(root, 'public', 'fonts', 'v4', 'p1.woff2')));
  assert.strictEqual(f.unitsPerEm, 2500);
  assert.strictEqual(f.colour, null);
  // Al-Fatiha's page: 29 words and 7 ayah numbers
  assert.strictEqual(f.cmap.size, 36);
  for (const g of f.cmap.values()) {
    assert.ok(f.advance(g) > 0);
    const c = f.contours(g);
    assert.ok(c.length > 0 && c.every((k) => k.length >= 3 && k.some((p) => p.on)));
  }
  const m = readFont(fs.readFileSync(path.join(root, 'public', 'fonts', 'tjb', 'p1.woff2')));
  assert.strictEqual(m.colour.palettes.length, 1);
  assert.strictEqual(m.colour.palettes[0].length, 4);
  assert.throws(() => readFont(Buffer.from('not a font at all, not even close')), /not a woff2/);
});

test('draws ayahs as outlines: the words, the medallions in their colours, the text for whoever reads it', () => {
  const fonts = fontCache(q);
  const svg = renderSvg(q, fonts, 112, 1, 4, opts());
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="[-\d. ]+" role="img">/);
  assert.ok(!/<text|<script|font-family/.test(svg), 'nothing in it needs a font or runs');
  assert.match(svg, /<desc>قُلْ هُوَ ٱللَّهُ أَحَدٌ ﴿١﴾/);
  assert.match(svg, /<g fill="#000000">/);
  // The site's blues, built into the medallion font: outline, ornament, disc
  for (const c of ['rgb(13,74,115)', 'rgb(90,174,221)', 'rgb(219,238,250)']) assert.ok(svg.includes(`fill="${c}"`), c);
  assert.ok(!svg.includes('filter'), 'no dark filter on a light picture');

  const dark = renderSvg(q, fonts, 112, 1, 4, opts('theme=dark&background=1b1f24'));
  assert.match(dark, /<feColorMatrix type="matrix" values="-5\.2060 14\.5816/);
  assert.match(dark, /<rect [^>]*fill="#1b1f24"\/>/);
  assert.match(dark, /<g fill="#e3e7eb">/);

  // Broken at the measure: a long ayah is several lines, and a narrower measure makes more
  const height = (s) => Number(/height="(\d+)"/.exec(s)[1]);
  const kursi = renderSvg(q, fonts, 2, 255, 255, opts());
  assert.ok(height(kursi) > height(renderSvg(q, fonts, 112, 1, 1, opts())) * 3);
  assert.ok(height(renderSvg(q, fonts, 2, 255, 255, opts('width=8'))) > height(kursi));
  // Size scales the whole picture
  const w = (s) => Number(/width="(\d+)"/.exec(s)[1]);
  assert.ok(Math.abs(w(renderSvg(q, fonts, 112, 1, 1, opts('size=128'))) / w(renderSvg(q, fonts, 112, 1, 1, opts('size=64'))) - 2) < 0.05);
});

test('takes only the choices it knows, in the shapes it knows', () => {
  assert.deepStrictEqual(opts(), { theme: 'light', color: '#000000', background: null, marker: null, number: null, weight: 0, size: 64, width: 16.75 });
  assert.deepStrictEqual(opts('theme=dark&color=FFF&background=%23102030&size=32&width=10'),
    { theme: 'dark', color: '#fff', background: '#102030', marker: null, number: null, weight: 0, size: 32, width: 10 });
  // A few CSS names, each as its hex; "transparent" is no background
  assert.deepStrictEqual(opts('color=White&marker_color=gold&number_color=navy&background=transparent&weight=2.5'),
    { theme: 'light', color: '#ffffff', background: null, marker: '#ffd700', number: '#000080', weight: 2.5, size: 64, width: 16.75 });
  for (const bad of ['theme=sepia', 'color=reddish', 'color=%23fff"/><script>', 'color=rgb(1,2,3)', 'background=url(x)',
    'marker_color=%23ff00ff;x', 'number_color=javascript:x', 'background=%23ffff', 'weight=4', 'weight=-1', 'weight=x',
    'size=0', 'size=1000', 'width=1', 'size=abc']) {
    assert.ok(opts(bad).error, bad);
  }
  assert.strictEqual(imageUrl(q, 2, 255, 255), 'https://readqurantoday.com/mcp/files/ayah-2-255.svg');
  assert.strictEqual(imageUrl(q, 2, 255, 257), 'https://readqurantoday.com/mcp/files/ayah-2-255-257.svg');
});

test('serves the picture at its address, and refuses what it cannot draw', async () => {
  const server = http.createServer((req, res) => {
    if (!serveFile(q, req, res)) { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/mcp/files/`;
  try {
    const ok = await fetch(base + 'ayah-112-1-4.svg?theme=dark');
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
    assert.match(ok.headers.get('content-disposition'), /^inline; filename="ayah-112-1-4\.svg"$/);
    assert.match(ok.headers.get('content-security-policy'), /default-src 'none'/);
    assert.match(await ok.text(), /<svg [\s\S]*feColorMatrix[\s\S]*<\/svg>$/);

    const head = await fetch(base + 'ayah-1-1.svg', { method: 'HEAD' });
    assert.strictEqual(head.status, 200);

    for (const [p, why] of [['ayah-112-5.svg', /has 4 ayahs/], ['ayah-115-1.svg', /no surah 115/],
      ['ayah-2-1-21.svg', /At most 20 ayahs/], ['ayah-2-5-3.svg', /"to" must be/], ['ayah-1-1.svg?color=reddish', /hex colour/], ['ayah-1-1.svg?weight=9', /weight is 0-3/]]) {
      const r = await fetch(base + p);
      assert.strictEqual(r.status, 400, p);
      assert.match(await r.text(), why, p);
    }
    assert.strictEqual((await fetch(base + 'ayah-2-255.png')).status, 404);

    const name = await fetch(base + 'surah-name-13.svg?color=ffffff&background=0b1f3a');
    assert.strictEqual(name.status, 200);
    assert.strictEqual(name.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
    assert.match(name.headers.get('content-disposition'), /^inline; filename="surah-name-13\.svg"$/);
    assert.match(await name.text(), /<title>سورة الرعد<\/title>[\s\S]*<g fill="#ffffff">/);
    assert.strictEqual((await fetch(base + 'surah-name-115.svg')).status, 400);
    assert.strictEqual((await fetch(base + 'surah-name-13.svg?color=%3Cx')).status, 400);
  } finally {
    await new Promise((ok) => server.close(ok));
  }
});

/* The number's colour and the disc's, as the picture paints them */
const fillsOf = (svg) => [...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
const medalGroup = (svg) => /<g fill="[^"]+"(?: filter="[^"]*")?>((?:<path[^>]*\/>)+)<\/g>\n<\/svg>$/.exec(svg)[1];

test('white words on a dark background: the ayah number keeps its own colour and stays readable', () => {
  const fonts = fontCache(q);
  const svg = renderSvg(q, fonts, 13, 28, 28, opts('color=ffffff&background=0b1f3a'));
  assert.match(svg, /<rect [^>]*fill="#0b1f3a"\/>/);
  assert.match(svg, /<g fill="#ffffff">/);
  const medal = fillsOf(medalGroup(svg));
  // The mushaf's medallion as it is: outline, ornament, the light disc, and the number in black on it
  assert.deepStrictEqual(medal.filter((f, i, all) => all.indexOf(f) === i).slice(-4),
    ['rgb(13,74,115)', 'rgb(90,174,221)', 'rgb(219,238,250)', 'rgb(0,0,0)']);
  assert.ok(!medal.includes('#ffffff'), 'nothing in the medallion takes the words\' colour');
  assert.ok(contrast('#000000', '#dbeefa') > 7);

  // A medallion of its own colour: its disc a light tint, the number whichever ink reads on it
  const gold = renderSvg(q, fonts, 13, 28, 28, opts('color=ffffff&background=0b1f3a&marker_color=c9a84c'));
  const g = fillsOf(medalGroup(gold));
  assert.ok(g.includes('#c9a84c'));
  const disc = g[g.length - 2], number = g[g.length - 1];
  assert.ok(contrast(number, disc) >= 4.5, `${number} on ${disc}`);
  // And a number of its own colour
  const red = renderSvg(q, fonts, 13, 28, 28, opts('color=ffffff&background=0b1f3a&number_color=ff0000'));
  assert.strictEqual(fillsOf(medalGroup(red)).pop(), '#ff0000');
  // Given its own colours, the medallion is not tinted for the dark theme as well
  assert.ok(!renderSvg(q, fonts, 13, 28, 28, opts('theme=dark&marker_color=c9a84c')).includes('filter'));
});

test('a background alone: the words take the mushaf ink that reads on it', () => {
  assert.strictEqual(opts('background=0b1f3a').color, '#e3e7eb');
  assert.strictEqual(opts('background=000').color, '#e3e7eb');
  assert.strictEqual(opts('background=fffdf7').color, '#000000');
  assert.strictEqual(opts('background=ffd700').color, '#000000');
  assert.strictEqual(opts('background=0b1f3a&color=ff0000').color, '#ff0000');   // a colour asked for is kept
  // The surah name's own inks, the site's blue and gold
  assert.strictEqual(imageOptions(new URLSearchParams('background=0b1f3a'), NAME_INK).color, '#c9a84c');
  assert.strictEqual(imageOptions(new URLSearchParams('background=ffffff'), NAME_INK).color, '#1a6fa3');
});

test('no choices: the picture is exactly as before', () => {
  const fonts = fontCache(q);
  const svg = renderSvg(q, fonts, 112, 1, 4, opts());
  assert.ok(!/stroke/.test(svg));
  assert.match(svg, /<g fill="#000000"><path/);
  assert.ok(svg.includes('fill="rgb(0,0,0)"') && svg.includes('fill="rgb(219,238,250)"'));
  assert.strictEqual(imageQuery({}), '');
  assert.strictEqual(imageQuery({ theme: 'light', weight: 0 }), '');
  // One look, one address, whatever order or spelling it was asked in
  assert.strictEqual(imageQuery({ weight: 1, background: '#0B1F3A', color: 'white', theme: 'dark' }),
    '?theme=dark&color=ffffff&background=0b1f3a&weight=1');
});

test('weight thickens the words, keeps the diacritics apart, and leaves the medallion alone', () => {
  const fonts = fontCache(q);
  const plain = renderSvg(q, fonts, 13, 28, 28, opts());
  const bold = renderSvg(q, fonts, 13, 28, 28, opts('weight=3&color=ffffff'));
  assert.match(bold, /<g fill="#ffffff" stroke="#ffffff" stroke-width="0\.77" stroke-linejoin="round" stroke-linecap="round">/);
  assert.ok(!/stroke/.test(medalGroup(bold)), 'no pen on the medallion');
  // Every word keeps every outline: a thicker pen adds a stroke, never merges paths
  assert.strictEqual((bold.match(/<path/g) || []).length, (plain.match(/<path/g) || []).length);
  // Drawn: the thickest pen joins no mark to its letter. A round stroke of width w covers the shape grown by
  // a disc of w/2, so the words are filled on a grid of quarter pixels and grown that far; pieces the mushaf
  // already sets a quarter pixel apart (touching on any screen) are counted as one before and after
  const cell = 4;
  for (const [s, a] of [[13, 28], [112, 1]]) {
    const svg = renderSvg(q, fonts, s, a, a, opts('weight=3'));
    const m = /<g fill="#000000" stroke="#000000" stroke-width="([\d.]+)"[^>]*>(.*?)<\/g>/.exec(svg);
    const grid = fill([...m[2].matchAll(/d="([^"]+)"/g)].map((x) => x[1]), cell);
    const before = pieces(grow(grid, 1));
    assert.ok(before > 10, `${s}:${a} has its marks`);
    assert.strictEqual(pieces(grow(grid, Number(m[1]) / 2 * cell)), before, `${s}:${a}: no mark joins its letter`);
  }
});

test('the surah name in the mushaf\'s heading face, with the same choices', () => {
  const font = readFont(fs.readFileSync(path.join(root, 'public', 'fonts', 'sura-names.woff2')));
  for (const s of q.surahs) {
    const svg = renderSurahName(q, font, s.id, imageOptions(new URLSearchParams(''), NAME_INK));
    assert.ok(svg, `surah ${s.id}`);
    assert.strictEqual((svg.match(/<path/g) || []).length, 2, `surah ${s.id}: the word and the name`);
  }
  const svg = renderSurahName(q, font, 13, imageOptions(new URLSearchParams('color=white&background=0b1f3a&weight=2'), NAME_INK));
  assert.match(svg, /<title>سورة الرعد<\/title>/);
  assert.match(svg, /<rect [^>]*fill="#0b1f3a"\/>/);
  assert.match(svg, /<g fill="#ffffff" stroke="#ffffff"/);
  assert.ok(!/<text|<script|font-family/.test(svg));
  assert.match(renderSurahName(q, font, 1, imageOptions(new URLSearchParams(''), NAME_INK)), /<g fill="#1a6fa3"><path/);
  assert.strictEqual(surahImageUrl(q, 13), 'https://readqurantoday.com/mcp/files/surah-name-13.svg');
});
