/**
 * The tools: a few general questions an assistant or an app can ask. They
 * read the same catalogues the site does (translations.json,
 * recitations.json, surahs.json), so a translation or a reciter added to the
 * site is offered here with no change to this file.
 *
 * Every ayah an answer gives carries two links to readqurantoday.com: its
 * own page (`link`: the Arabic, a translation, the tafsir, its words) and the
 * reader opened at it (`read`: the mushaf page, to read on and listen), so an
 * assistant quoting it has a source to give and a reader a place to go.
 * Recordings are links, not the audio: they are tens of megabytes, and the
 * listener's player fetches them from the same bucket the site plays them
 * from. Files to save are links too (get_file, files.js).
 */
'use strict';

const { z } = require('zod');
const { MAX_RESULTS, DEFAULT_TRANSLATION, fold, reply, fail, checkAyahs, translationName, saveLink } = require('./shared');
const { playerMeta } = require('./app');
const { fileUrl, fileName, datasets, MAX_IMAGE_AYAHS } = require('./files');
const { qcf: mushafGlyphs, HOW, EDITION, imageUrl, imageOptions, imageQuery, surahImageUrl, NAME_INK, MAX_WEIGHT } = require('./qcf');

const colourArg = (what) => z.string().max(32).optional().describe(`${what}: a hex colour ("ffffff", "#0b1f3a") or a name such as white, black, gold`);

const surahArg = z.number().int().min(1).max(114).describe('Surah number, 1-114');

/* The Arabic as the search compares it, folded once rather than on every search */
const foldedArabic = new WeakMap();
function arabicIndex(q) {
  if (!foldedArabic.has(q)) foldedArabic.set(q, q.plain.map((row) => fold(row.t)));
  return foldedArabic.get(q);
}

function registerTools(server, q) {
  // The directories read a tool's name and all three hints from its annotations, each said outright.
  // Each name is kept on the server, so the counts know a real tool from a probe's made-up one
  server.toolNames = server.toolNames || new Set();
  const tool = (name, def, fn) => {
    server.toolNames.add(name);
    return server.registerTool(name, {
      ...def,
      annotations: { title: def.title, readOnlyHint: true, destructiveHint: false, openWorldHint: false, ...def.annotations },
    }, fn);
  };

  tool('get_ayah', {
    title: 'Get ayahs',
    description:
      'The Arabic of one ayah or a run of them (up to 50), with a translation. The Arabic is the Uthmani text with ' +
      'every mark and its ayah number; quote it exactly as given. ' +
      'Defaults to the King Fahd Complex English (Hilali & Muhsin Khan). ' +
      '"image" links to the ayahs drawn in the mushaf\'s own type, as the site and app show them (an SVG), and ' +
      '"surah_image" to "سورة" and the surah\'s name in the mushaf\'s ornamental heading face. ' +
      'To fit a design, ask for its colours here rather than recolouring the picture after: color for the words, ' +
      'background (else transparent; given alone, the words take an ink that reads on it), marker_color and ' +
      'number_color for the ayah-number medallion (else the mushaf\'s own colours, which read on any background), ' +
      'weight 0-3 for a thicker pen that keeps the diacritics apart, theme dark. ' +
      'Recolouring the SVG by hand can hide the ayah number; these choices never do. ' +
      'With qcf: true, each ayah also carries its QCF v4 glyphs and page fonts, to draw it in that type yourself.',
    inputSchema: {
      surah: surahArg,
      ayah: z.number().int().min(1).describe('First ayah'),
      to: z.number().int().min(1).optional().describe('Last ayah, for a run; defaults to the first'),
      translation: z.string().optional().describe('Translation id, e.g. "hilali", "sahih", "urdu_junagarhi"; "none" for the Arabic alone'),
      qcf: z.boolean().optional().describe('Also give each ayah in the mushaf\'s own type: its QCF v4 glyphs and the fonts that draw them'),
      color: colourArg('The words\' colour in the pictures'),
      background: colourArg('A background for the pictures, else transparent; "transparent" says so'),
      marker_color: colourArg('The ayah-number medallion\'s colour, else the mushaf\'s'),
      number_color: colourArg('The number inside the medallion, else the mushaf\'s (or whichever reads on marker_color)'),
      weight: z.number().min(0).max(MAX_WEIGHT).optional().describe(`A thicker pen for the words, 0-${MAX_WEIGHT}; 0 (the default) is the mushaf's own`),
      theme: z.enum(['light', 'dark']).optional().describe('The site\'s dark reading colours for the pictures'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: playerMeta,
  }, ({ surah: s, ayah, to, translation, qcf, color, background, marker_color, number_color, weight, theme }) => {
    const last = to || ayah;
    const bad = checkAyahs(q, s, ayah, last);
    if (bad) return fail(bad);
    // The pictures' choices, checked as their addresses will check them, and put in one order so one look has one address
    const look = { theme, color, background, marker_color, number_color, weight };
    const asked = new URLSearchParams(Object.entries(look).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    const checked = imageOptions(asked, NAME_INK);
    if (checked.error) return fail(checked.error);
    const query = imageQuery(look);
    const tid = translation || DEFAULT_TRANSLATION;
    if (tid !== 'none' && !q.hasTranslation(tid)) return fail(`No translation "${tid}"; list_translations gives the ids.`);
    const text = tid === 'none' ? null : q.translation(tid, s);
    const info = q.surah(s);
    const ayahs = [];
    for (let a = ayah; a <= last; a++) {
      ayahs.push({
        ref: `${s}:${a}`,
        arabic: q.ayahText(s, a),
        ...(text ? { translation: text[a - 1] } : {}),
        page: q.page(s, a),
        ...(qcf ? { qcf: mushafGlyphs(q, s, a) } : {}),
        link: q.ayahLink(s, a),
        read: q.readerLink(s, a),
      });
    }
    // One picture for a run a picture can hold; a longer one in pieces that can
    const pictures = [];
    for (let a = ayah; a <= last; a += MAX_IMAGE_AYAHS) pictures.push(imageUrl(q, s, a, Math.min(last, a + MAX_IMAGE_AYAHS - 1), query));
    const value = {
      surah: { number: s, name: info.en, arabic: info.name, ayahs: info.v },
      ...(text ? { translation: translationName(q, tid) } : {}),
      ayahs,
      ...(pictures.length === 1 ? { image: pictures[0] } : { images: pictures }),
      surah_image: surahImageUrl(q, s, query),
      ...(qcf ? { qcf: { edition: EDITION, how: HOW } } : {}),
      link: q.link(s),
    };
    // The player opens at these ayahs, from structuredContent, and fetches their recitation itself
    return { ...reply(value), structuredContent: value };
  });

  tool('search', {
    title: 'Search the Quran',
    description:
      'Ayahs containing the words given: in the Arabic (diacritics optional) or, with "translation", ' +
      'in that translation; words with no Arabic letter search the English (Hilali & Khan) unless a translation is named. ' +
      'Up to 50 results, each with its reference and link.',
    inputSchema: {
      query: z.string().min(2).max(200),
      translation: z.string().optional().describe('Search this translation instead of the Arabic, e.g. "hilali"'),
      limit: z.number().int().min(1).max(MAX_RESULTS).optional().describe('Default 10'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ query, translation, limit }) => {
    // Words in another script are not in the Arabic: an English word searches the English by default
    if (!translation && !/[؀-ۿ]/.test(query)) translation = 'hilali';
    const want = fold(query);
    const most = limit || 10;
    const found = [];
    let total = 0;
    if (translation) {
      if (!q.hasTranslation(translation)) return fail(`No translation "${translation}"; list_translations gives the ids.`);
      for (const info of q.surahs) {
        const text = q.translation(translation, info.id) || [];
        text.forEach((t, i) => {
          if (!fold(t).includes(want)) return;
          total++;
          if (found.length < most) {
            found.push({ ref: `${info.id}:${i + 1}`, surah: info.en, text: t, link: q.ayahLink(info.id, i + 1), read: q.readerLink(info.id, i + 1) });
          }
        });
      }
    } else {
      const index = arabicIndex(q);
      q.plain.forEach((row, i) => {
        if (!index[i].includes(want)) return;
        total++;
        if (found.length < most) {
          found.push({
            ref: `${row.s}:${row.a}`, surah: q.surah(row.s).en,
            arabic: q.ayahText(row.s, row.a), link: q.ayahLink(row.s, row.a), read: q.readerLink(row.s, row.a),
          });
        }
      });
    }
    return reply({ query, in: translation ? translationName(q, translation) : 'Arabic', total, results: found });
  });

  tool('get_tafsir', {
    title: 'Get tafsir',
    description: 'The Tafsir al-Muyassar (King Fahd Complex, Arabic) of one ayah or a run of them, up to 50.',
    inputSchema: {
      surah: surahArg,
      ayah: z.number().int().min(1),
      to: z.number().int().min(1).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ surah: s, ayah, to }) => {
    const last = to || ayah;
    const bad = checkAyahs(q, s, ayah, last);
    if (bad) return fail(bad);
    const text = q.tafsir(s);
    const out = [];
    for (let a = ayah; a <= last; a++) out.push({ ref: `${s}:${a}`, tafsir: text[a - 1], link: q.ayahLink(s, a), read: q.readerLink(s, a) });
    return reply({ tafsir: 'Al-Tafsir al-Muyassar, King Fahd Complex (Arabic)', ayahs: out, link: q.link(s) });
  });

  tool('word_by_word', {
    title: 'Word by word',
    description: 'Each word of an ayah: its Latin reading and its meaning, in English or one of the other languages that have word meanings.',
    inputSchema: {
      surah: surahArg,
      ayah: z.number().int().min(1),
      language: z.string().optional().describe('Language code for the meanings; default "en"'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ surah: s, ayah, language }) => {
    const bad = checkAyahs(q, s, ayah, ayah);
    if (bad) return fail(bad);
    const lang = language || 'en';
    const langs = q.wordLanguages();
    if (!langs.includes(lang)) return fail(`Word meanings are in: ${langs.join(', ')}.`);
    const { latin, meaning } = q.words(s, lang);
    const said = latin[ayah - 1], means = meaning[ayah - 1];
    // A word missing in the language is given in English, as the site shows it, and marked so
    const english = lang === 'en' ? means : q.words(s, 'en').meaning[ayah - 1];
    return reply({
      ref: `${s}:${ayah}`,
      arabic: q.ayahText(s, ayah),
      language: lang,
      words: said.map((l, i) => (means[i]
        ? { position: i + 1, transliteration: l, meaning: means[i] }
        : { position: i + 1, transliteration: l, meaning: english[i], meaningLanguage: 'en' })),
      link: q.ayahLink(s, ayah),
      read: q.readerLink(s, ayah),
    });
  });

  tool('get_recitation', {
    title: 'Get a recitation',
    description:
      'The recording of a surah: a link to the MP3, its length, and where each ayah starts and ends, ' +
      'in seconds, with a link that starts at a given ayah, or plays a run of ayahs and stops.',
    inputSchema: {
      surah: surahArg,
      reciter: z.string().optional().describe('Reciter id; defaults to the site\'s own'),
      ayah: z.number().int().min(1).optional().describe('An ayah to start the link at'),
      to: z.number().int().min(1).optional().describe('With ayah: the last ayah of a run to play, e.g. ayah 1 to 5'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: playerMeta,
  }, ({ surah: s, reciter, ayah, to }) => {
    const id = reciter || q.recitations.default;
    const r = q.recitation(id);
    if (!r) return fail(`No reciter "${id}"; list_reciters gives the ids.`);
    const t = q.timing(id, s);
    if (!t) return fail(`${r.name} (${id}) has no recording of surah ${s} here.`);
    const info = q.surah(s);
    if (ayah && ayah > info.v) return fail(`Surah ${s} has ${info.v} ayahs.`);
    if (to && !ayah) return fail('"to" ends a run: give "ayah" to start it.');
    if (to && (to < ayah || to > info.v)) return fail(`"to" must be between ${ayah} and ${info.v}.`);
    const audio = `${q.AUDIO}/${t.audioPath}`;
    const sec = (ms) => Math.round(ms) / 1000;
    // A run plays by the link alone: a media fragment, #t=start,end, which browsers stop at the end of
    const run = to ? { endAyah: to, playRange: `${audio}#t=${sec(t.ayah[ayah - 1][0])},${sec(t.ayah[to - 1][1])}` } : {};
    const value = {
      surah: { number: s, name: info.en, arabic: info.name },
      reciter: { id, name: r.name, arabic: r.nameAr, note: r.note || undefined },
      audio,
      ...(ayah ? { startAyah: ayah, startAt: `${audio}#t=${sec(t.ayah[ayah - 1][0])}` } : {}),
      ...run,
      duration: Math.round(t.duration),
      ayahs: t.ayah.map(([a, b], i) => ({ ayah: i + 1, start: sec(a), end: sec(b) })),
      link: q.link(s),
      // The same recording on the site, in the mushaf, from the ayah asked for
      read: q.readerLink(s, ayah),
    };
    // The player draws from structuredContent; the mushaf's own glyphs ride in _meta, for it and not the model
    return {
      ...reply(value),
      structuredContent: value,
      _meta: { 'com.readqurantoday/mushaf': { fonts: `${q.SITE}/fonts/v4/`, ayahs: q.mushaf(s) } },
    };
  });

  tool('get_file', {
    title: 'Get a file',
    description:
      'Links to download a surah\'s files: "text", the Arabic (optionally with a translation and the ' +
      'Tafsir al-Muyassar) as a .txt; "audio", its recording as an MP3 (leave out the surah for all of a ' +
      'reciter\'s); "timing", where each ayah and word of a recording starts and ends, as JSON; "font", the ' +
      'mushaf\'s fonts for the surah\'s pages (QCF v4, one a page) with the glyphs each ayah is written in; ' +
      '"data", for developers, the whole data sets (the Uthmani text, a translation or the tafsir in one file, ' +
      'the mushaf layout, word by word), with their sources.',
    inputSchema: {
      kind: z.enum(['text', 'audio', 'timing', 'font', 'data']),
      surah: surahArg.optional().describe('Surah number, 1-114; needed for all but audio'),
      translation: z.string().optional().describe('For text: a translation id to put under each ayah, e.g. "hilali"; for data: the translation to give whole'),
      tafsir: z.boolean().optional().describe('For text: the Tafsir al-Muyassar under each ayah'),
      reciter: z.string().optional().describe('For audio and timing: reciter id; defaults to the site\'s own'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ kind, surah: s, translation, tafsir, reciter }) => {
    if (kind === 'data') {
      if (translation && !q.hasTranslation(translation)) return fail(`No translation "${translation}"; list_translations gives the ids.`);
      const sets = datasets(q);
      return reply({
        ...(translation ? { download: `${q.SITE}/mcp/files/translation-${translation}.json`, translation: translationName(q, translation) } : {}),
        datasets: sets,
        note: 'Credit each source as given. Free to use; the files are read-only and rate-limited.',
      });
    }
    if (kind === 'text') {
      if (!s) return fail('A text file is one surah: give its number.');
      if (translation && !q.hasTranslation(translation)) return fail(`No translation "${translation}"; list_translations gives the ids.`);
      const opts = { translation, tafsir };
      const info = q.surah(s);
      return reply({
        surah: { number: s, name: info.en, arabic: info.name, ayahs: info.v },
        file: fileName(q, s, opts),
        contains: ['Arabic', ...(translation ? [translationName(q, translation)] : []), ...(tafsir ? ['Tafsir al-Muyassar'] : [])],
        download: fileUrl(q, s, opts),
        link: q.link(s),
      });
    }
    if (kind === 'font') {
      if (!s) return fail('Fonts are given for a surah: give its number.');
      const info = q.surah(s);
      const pages = [];
      for (let p = info.from; p <= info.to; p++) {
        const font = `${q.SITE}/fonts/v4/p${p}.woff2`;
        pages.push({ page: p, font, download: saveLink(font) });
      }
      return reply({
        surah: { number: s, name: info.en, arabic: info.name, pages: [info.from, info.to] },
        // Each word is one glyph, drawn right only in its own page's font
        fonts: pages,
        ayahs: q.mushaf(s).map((pieces, i) => ({
          ayah: i + 1,
          glyphs: pieces.map(([page, g]) => ({ page, text: g.join(' ') })),
          // The site and app close it with this medallion, from the page's medallion font, not the plain number above
          end: mushafGlyphs(q, s, i + 1).end,
        })),
        plainArabicFont: `${q.SITE}/fonts/UthmanicHafs1Ver18.woff2`,
        note: 'The QCF v4 fonts draw the glyphs given, a page\'s in its own font; each ayah\'s last glyph is its number, ' +
          'which the site draws as "end": a coloured medallion from end.font. For ordinary Arabic text use plainArabicFont.',
        link: q.link(s),
      });
    }
    const id = reciter || q.recitations.default;
    const r = q.recitation(id);
    if (!r) return fail(`No reciter "${id}"; list_reciters gives the ids.`);
    if (kind === 'timing') {
      if (!s) return fail('A timing file is for one surah: give its number.');
      if (!q.timing(id, s)) return fail(`${r.name} (${id}) has no recording of surah ${s} here.`);
      return reply({
        surah: { number: s, name: q.surah(s).en },
        reciter: { id, name: r.name },
        download: saveLink(q.timingLink(id, s)),
        open: q.timingLink(id, s),
        contains: 'The MP3\'s length, and where each ayah and each word starts and ends, in milliseconds',
        audio: `${q.AUDIO}/${q.timing(id, s).audioPath}`,
        link: q.link(s),
      });
    }
    const mp3 = (n) => {
      const t = q.timing(id, n);
      const url = `${q.AUDIO}/${t ? t.audioPath : ''}`;
      return t && { surah: n, name: q.surah(n).en, download: saveLink(url), play: url, minutes: Math.round(t.duration / 60) };
    };
    const files = (s ? [s] : q.surahs.map((x) => x.id)).map(mp3).filter(Boolean);
    if (!files.length) return fail(`${r.name} (${id}) has no recording of surah ${s} here.`);
    return reply({
      reciter: { id, name: r.name, arabic: r.nameAr, note: r.note || undefined },
      files,
      note: '"download" saves the MP3 when opened; "play" opens it in the browser\'s player.',
      ...(s ? { link: q.link(s) } : {}),
    });
  });

  tool('list_surahs', {
    title: 'List the surahs',
    description: 'All 114 surahs: number, names, ayah count and mushaf pages.',
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => reply(q.surahs.map((s) => ({
    number: s.id, name: s.en, arabic: s.name, ayahs: s.v, pages: [s.from, s.to], link: q.link(s.id),
  }))));

  tool('list_translations', {
    title: 'List the translations',
    description: 'The translations on offer, optionally for one language: id, language, translator, source. Also which languages have word-by-word meanings.',
    inputSchema: {
      language: z.string().optional().describe('A language name or code to narrow to, e.g. "urdu" or "ur"'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ language }) => {
    const want = language ? fold(language) : null;
    // A code is matched whole ("ur" is not in "Turkish"); a name may be part of one ("kurd")
    const isCode = want && q.translations.some((t) => t.lang === want);
    const list = q.translations.filter((t) => !want || (isCode ? t.lang === want
      : [t.language.en, t.language.native, t.language.ar].some((x) => x && fold(x).includes(want))));
    return reply({
      translations: list.map((t) => ({ id: t.id, language: t.language.en, code: t.lang, translator: t.name.en, source: translationName(q, t.id) })),
      wordByWordLanguages: q.wordLanguages(),
    });
  });

  tool('list_reciters', {
    title: 'List the reciters',
    description: 'The recordings on offer: id, reciter, and what tells two recordings by one voice apart.',
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => reply({
    default: q.recitations.default,
    reciters: q.recitations.recitations.map((r) => ({ id: r.id, name: r.name, arabic: r.nameAr, note: r.note || undefined })),
  }));
}

module.exports = { registerTools };
