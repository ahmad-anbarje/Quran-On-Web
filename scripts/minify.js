/**
 * The reader's scripts and stylesheets, minified beside their sources:
 * public/js/app.js -> public/js/app.min.js, public/css/style.css -> style.min.css.
 *
 * The sources are written to be read, and half their weight is the comments
 * saying why: 122 KB over the wire for the lot, 53 KB minified. The pages ask
 * for the .min files (build-pages.js points them there); the sources stay the
 * ones to edit.
 *
 * The reader's scripts go out as one, js/reader.min.js: the same scripts in
 * the same order, sharing the same globals, since thirty requests open the
 * first page later than one. The few asked for on their own, and the
 * stylesheets, whose url(../fonts/...) counts on their folder, stay apart.
 *
 * esbuild is a dev dependency. Where it is not installed (the Docker image
 * builds the pages without installing anything) the committed .min files are
 * left as they are; CI, which has it, fails a push whose .min files are stale.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');

/* Browsers as old as the reader is meant to open in */
const TARGET = ['es2017', 'chrome61', 'safari11', 'firefox60'];

/* In the order they run: what a script needs as it starts comes before it */
const READER = [
  'dom', 'store', 'i18n', 'fmt', 'floating', 'mushaf', 'timing', 'wordtip', 'player-markup',
  'recite', 'ayahs', 'listen', 'pager', 'offline', 'leaves', 'zoom', 'report',
  'search', 'reads', 'flash', 'turners', 'settings', 'langmenu', 'sheet', 'saved',
  'surahlist', 'panels', 'app', 'appcard',
].map((name) => `js/${name}.js`);

/* theme before the first paint, timing for the video maker, tafsir when the meaning window first opens */
const SOURCES = [
  'js/theme.js', 'js/timing.js', 'js/tafsir.js',
  'css/style.css', 'css/recite.css', 'css/fonts.css',
];

function minName(file) { return file.replace(/\.(js|css)$/, '.min.$1'); }

/* Fonts are cached for a year as immutable, so each url() a stylesheet names carries ?v= with a hash of the
   file, as build-pages.js does for scripts: a changed font is a new address, the same one a cached copy */
function versionUrls(css, file) {
  return css.replace(/url\((["']?)(\.\.\/[^)"'?#]+)\1\)/g, (all, quote, rel) => {
    const f = path.join(PUBLIC, path.dirname(file), rel);
    if (!fs.existsSync(f)) return all;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
    return `url(${quote}${rel}?v=${hash}${quote})`;
  });
}

/** Writes the .min files and returns how many changed, or null without esbuild. */
function build() {
  let esbuild;
  try { esbuild = require('esbuild'); } catch (e) { return null; }
  const minified = (file) => esbuild.transformSync(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), {
    loader: file.endsWith('.css') ? 'css' : 'js',
    minify: true,
    target: TARGET,
    legalComments: 'none',
  }).code;

  const outputs = SOURCES.map((file) => [minName(file), file.endsWith('.css') ? versionUrls(minified(file), file) : minified(file)]);
  outputs.push(['js/reader.min.js', READER.map(minified).join('')]);

  let changed = 0;
  for (const [name, out] of outputs) {
    const dest = path.join(PUBLIC, name);
    const was = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
    if (was !== out) { fs.writeFileSync(dest, out); changed++; }
  }
  return changed;
}

module.exports = { build, minName, READER, SOURCES };
