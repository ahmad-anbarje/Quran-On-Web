/**
 * The reader at each language's own addresses: /en/, /en/surah/<n>/ and /en/juz/<n>/.
 *
 * The same mushaf as the Arabic pages, with the head and the text for search
 * engines in the language, so a search in it has a page of its own to find.
 * Every page names its twins in the other languages with hreflang.
 *
 * What each language says is in page-languages.json; "Surah" and "Juz" come
 * from the interface's own words in public/i18n/. Built by build-pages.js,
 * which lends its head and schema parts.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const LANGUAGES = require('./page-languages.json');

const PUBLIC = path.join(__dirname, '..', 'public');
const CODES = Object.keys(LANGUAGES);
const RTL = ['ur', 'fa'];

const readJson = (...at) => JSON.parse(fs.readFileSync(path.join(PUBLIC, ...at), 'utf8'));
const fill = (words, vars) => words.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? vars[k] : all));

const bare = (word) => word.normalize('NFD').toLowerCase().replace(/[^\p{L}]/gu, '');

/** A language's own way of naming a surah and a juz. */
function wordsOf(code) {
  const own = LANGUAGES[code];
  const ui = code === 'en' ? {} : readJson('i18n', `${code}.json`);
  const called = ui['Surah {name}'] || 'Surah {name}';
  const juz = ui['Juz {n}'] || 'Juz {n}';
  return {
    ...own,
    surah: (s) => fill(called, { name: own.names ? own.names[s.id - 1] : s.en }),
    juz: (n) => fill(juz, { n }),
    // Searched as often as the name: "sourate la caverne"; a name that means nothing else is not said twice
    also: (s) => {
      const name = own.names ? own.names[s.id - 1] : s.en, meaning = (own.meanings && own.meanings[s.id - 1]) || '';
      return bare(meaning) === bare(name) ? '' : meaning;
    },
  };
}

/** The interface's words are asked for with the page, so it does not open in English first. */
function dictionary(code, version) {
  return code === 'en' ? ''
    : `  <link rel="preload" as="fetch" crossorigin href="/i18n/${code}.json?v=${version}">\n`;
}

/** The Arabic shell, opened in the language and linking to its pages. */
function shellIn(shell, code, version) {
  const rtl = RTL.includes(code);
  return shell
    .replace('<html lang="ar" dir="rtl">', `<html lang="${code}" dir="${rtl ? 'rtl' : 'ltr'}">`)
    .replace('<body data-lang="ar" class="ui-rtl">', `<body data-lang="en"${rtl ? ' class="ui-rtl"' : ''}>`)
    .replace(/href="\/(surah|juz)\/(\d+)\/"/g, `href="/${code}/$1/$2/"`)
    .replace('</head>', () => `${dictionary(code, version)}</head>`);
}

function buildOne(code, { shell, surahs, juz, site, version, parts }) {
  const { esc, fit, headFor, preloadFont, schemaScript, crumbs, recitationOf, reciterName, schemaFor } = parts;
  const words = wordsOf(code);
  const base = shellIn(shell, code, version);
  const home = `${site}/${code}/`;
  const urls = [];
  const book = {
    '@type': 'Book', name: words.quran, alternateName: 'القرآن الكريم',
    bookEdition: 'Madinah Mushaf', numberOfPages: 604, url: home,
  };

  const write = (at, html) => {
    const dir = path.join(PUBLIC, code, at);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    urls.push(`${home}${at}`);
  };

  const inside = (page, article, schema, font) => page
    .replace('</head>', () => preloadFont(font))
    .replace(/<h1 id="brand-title">([\s\S]*?)<\/h1>/, '<p class="brand-title">$1</p>')
    .replace('</body>', () => `  <article class="sr-only" lang="${code}" dir="${RTL.includes(code) ? 'rtl' : 'ltr'}">\n${article}  </article>\n</body>`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => schemaScript(schema));

  write('', headFor(base, fit(words.home), words.homeAbout, home));

  surahs.forEach((s) => {
    const name = words.surah(s), also = words.also(s);
    const full = also ? `${name} (${also})` : name;
    const url = `${home}surah/${s.id}/`;
    const says = { surah: name, v: s.v, from: s.from, to: s.to, by: words.by, who: reciterName(recitationOf(s), RTL.includes(code)) };
    const article =
      `    <h1>${esc(full)}</h1>\n` +
      `    <p>${esc(fill(words.facts, says))}</p>\n` +
      `    <p><a href="/surah/${s.id}/" hreflang="ar" lang="ar">سورة ${esc(s.name)}</a></p>\n` +
      `    <p>${esc(fill(words.meaning, says))}</p>\n` +
      readJson('data', 'translation', words.text, `${s.id}.json`)
        .map((t, i) => `    <p>${i + 1}. ${esc(t)}</p>\n`).join('');
    const schema = { ...schemaFor(shell, s), name: full, alternateName: `سورة ${s.name}`, url, isPartOf: book };
    write(`surah/${s.id}/`, inside(
      headFor(base, fit(fill(words.title, { surah: full })), fill(words.about, says), url),
      article, [schema, crumbs(name, url, words.quran, home)], s.from));
  });

  juz.forEach((j) => {
    const name = words.juz(j.id);
    const url = `${home}juz/${j.id}/`;
    const says = { juz: name, from: j.from, to: j.to, first: words.surah(j.first), last: words.surah(j.last) };
    const about = fill(words.juzAbout, says);
    const article =
      `    <h1>${esc(name)}</h1>\n    <p>${esc(about)}</p>\n    <ul>\n` +
      surahs.filter((s) => s.from <= j.to && s.to >= j.from)
        .map((s) => `      <li><a href="/${code}/surah/${s.id}/">${esc(words.surah(s))}</a></li>\n`).join('') +
      '    </ul>\n';
    write(`juz/${j.id}/`, inside(
      headFor(base, fit(fill(words.juzTitle, says)), about, url), article,
      [{ '@context': 'https://schema.org', '@type': 'CreativeWork', name, url, position: j.id, inLanguage: 'ar', isPartOf: book },
        crumbs(name, url, words.quran, home)], j.from));
  });

  return urls;
}

const build = (given) => CODES.flatMap((code) => buildOne(code, given));

module.exports = { CODES, build };
