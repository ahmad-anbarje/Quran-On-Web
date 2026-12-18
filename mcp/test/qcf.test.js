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
const { qcf, imageOptions, fontCache, renderSvg, imageUrl } = require('../src/qcf');
const { serveFile } = require('../src/files');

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
  assert.deepStrictEqual(opts(), { theme: 'light', color: '#000000', background: null, size: 64, width: 16.75 });
  assert.deepStrictEqual(opts('theme=dark&color=FFF&background=%23102030&size=32&width=10'),
    { theme: 'dark', color: '#fff', background: '#102030', size: 32, width: 10 });
  for (const bad of ['theme=sepia', 'color=red', 'color=%23fff"/><script>', 'background=url(x)', 'size=0', 'size=1000', 'width=1', 'size=abc']) {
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
      ['ayah-2-1-21.svg', /At most 20 ayahs/], ['ayah-2-5-3.svg', /"to" must be/], ['ayah-1-1.svg?color=red', /hex colour/]]) {
      const r = await fetch(base + p);
      assert.strictEqual(r.status, 400, p);
      assert.match(await r.text(), why, p);
    }
    assert.strictEqual((await fetch(base + 'ayah-2-255.png')).status, 404);
  } finally {
    await new Promise((ok) => server.close(ok));
  }
});
