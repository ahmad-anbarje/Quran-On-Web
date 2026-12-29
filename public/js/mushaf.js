/**
 * Mushaf page rendering.
 *
 * Each page has its own QCF font holding one glyph per printed word, so a
 * page's glyph codes only mean anything in that page's own font. Lines and
 * fonts are built as the reader reaches them and dropped afterwards.
 *
 * The type size is decided in CSS; here we settle only the two ends — a line
 * drawn wider than the rest, and one short enough to be centred.
 */
(function (global) {
  'use strict';

  var SEP = '|';

  /* Surah name glyphs live in sura-names.woff2, addressed by reading the
     surah's decimal number as if it were hexadecimal: 4 -> E004, 10 -> E010,
     114 -> E114. */
  function surahGlyph(n) {
    return String.fromCharCode(0xE000 + parseInt(String(n).padStart(3, '0'), 16));
  }

  /* The word سورة, drawn in the same hand as the names. It sits at U+E000,
     just below the 114 names, which is why the numbering starts at E001. */
  var SURAH_WORD = String.fromCharCode(0xE000);

  /* The word and the name together, as the mushaf heads a surah: two spans so
     CSS can set the gap. Not a space — this font has none to set it with. */
  function surahTitle(n) {
    return '<span class="sw">' + SURAH_WORD + '</span>' +
           '<span class="sn">' + surahGlyph(n) + '</span>';
  }

  /* ---------- font registry ----------------------------------------------
     Adding a face to document.fonts, or deleting one, makes the browser
     re-shape every piece of text on the page at the next layout: about a
     tenth of a second on a fast machine, several on a phone, mostly spent on
     the surah's own text kept for crawlers and screen readers. Loading a
     face that is already registered costs nothing. So the faces are changed
     in batches, a batch costing what one change does: every page of a surah
     is registered when it opens, and the last surah's go in the same breath.
     Registering fetches nothing; a page's font is downloaded when the page
     is built, as before.

     Faces outside the open surah (a neighbour warmed ahead of a turn) are
     still kept to a few, oldest first, so a long session does not leave
     hundreds behind. The pinned ones are the Basmalah's, which every page
     uses. */

  var MAX_FACES = 24;     // beyond the open surah's own
  var faces  = {};        // family -> { face, promise }
  var order  = [];        // families, least recently used first
  var pinned = {};
  var surahFaces = {};    // the open surah's families, kept for as long as it is open

  function touch(family) {
    var i = order.indexOf(family);
    if (i >= 0) order.splice(i, 1);
    order.push(family);
  }

  function drop(family) {
    /* Never fetched: whoever is waiting on it hears so, rather than waiting for good */
    var f = faces[family];
    if (f.promise && !f.started) f.reject(new Error('dropped before it was fetched'));
    order.splice(order.indexOf(family), 1);
    try { document.fonts.delete(faces[family].face); } catch (e) { /* already gone */ }
    delete faces[family];
  }

  /* All in one go, so the deletions cost one re-shape between them. */
  function evict() {
    var spare = order.filter(function (f) { return !pinned[f] && !surahFaces[f]; });
    while (spare.length > MAX_FACES) drop(spare.shift());
  }

  function register(family, version, page) {
    if (faces[family]) return;
    var face = new FontFace(family, 'url(/fonts/' + version + '/p' + page + '.woff2)');
    document.fonts.add(face);
    faces[family] = { face: face, promise: null };
  }

  function familyFor(version, page) { return 'QCF-' + version + '-' + page; }

  /** Is this page's face still registered, or has it been evicted since? */
  function hasFont(version, page) {
    return !!faces[familyFor(version, page)];
  }

  /* Register a page's font and resolve once it is usable. The family carries
     the version, so switching version re-fits against the right metrics. */
  /* ---------- the order fonts are fetched in --------------------------------
     Turning fast asked for every page flipped past, four fonts a click in
     spread mode, all at once: twenty clicks were some 13 MB sharing one
     connection, and the pages the reader stopped on came in last, half a
     minute later on a modest line, blank until then. So a few are fetched
     at a time, the latest asked for first, and a neighbour warmed ahead of
     a turn only after every page actually wanted. */

  var MAX_FETCHING = 3;
  var fetching = 0;
  var waiting = [];       // families, in the order they will be fetched

  function next() {
    while (fetching < MAX_FETCHING && waiting.length) {
      var family = waiting.shift();
      if (!faces[family] || faces[family].started) continue;   // evicted, or already under way
      fetching++;
      fetchFace(family, faces[family]);
    }
  }
  function fetchFace(family, f) {
    f.started = true;
    f.face.load().then(f.resolve, function (err) {
      // Let go of, so the next to ask for this page fetches it again
      if (faces[family] === f) drop(family);
      f.reject(err);
    }).then(done, done);
  }
  function done() { fetching--; next(); }

  /* Put a family in the line: one being looked at goes to its head; one only
     warmed goes behind everything wanted, ahead of older warmings. */
  function queue(family, warm) {
    var f = faces[family];
    var at = waiting.indexOf(family);
    if (at >= 0) {
      if (warm || !f.warm) return;            // already as far forward as it should be
      waiting.splice(at, 1);
    }
    f.warm = !!warm;
    if (!warm) { waiting.unshift(family); return; }
    var i = 0;
    while (i < waiting.length && faces[waiting[i]] && !faces[waiting[i]].warm) i++;
    waiting.splice(i, 0, family);
  }

  /* `warm` asks for a page that is not on screen yet: it waits for the ones
     that are. */
  function loadPageFont(version, page, pin, warm) {
    var family = familyFor(version, page);
    if (pin) pinned[family] = true;

    register(family, version, page);
    var f = faces[family];
    if (!f.promise) {
      f.promise = new Promise(function (resolve, reject) { f.resolve = resolve; f.reject = reject; })
        .then(function () { return family; });
    }
    if (!f.started) { queue(family, warm); next(); }
    touch(family);
    evict();
    return f.promise;
  }

  /**
   * The faces a surah's pages need, registered in one batch as it opens,
   * and the last surah's dropped in the same one. Nothing is fetched here.
   */
  function prepareFonts(version, pages) {
    surahFaces = {};
    pages.forEach(function (p) {
      surahFaces[familyFor(version, p)] = true;
      // The plain edition's ayah medallions are the surah's too, and as unwelcome to lose from a page on show
      if (version === 'v4') surahFaces[familyFor('tjb', p)] = true;
    });
    order.slice().forEach(function (f) { if (!pinned[f] && !surahFaces[f]) drop(f); });
    pages.forEach(function (p) {
      var family = familyFor(version, p);
      register(family, version, p);
      touch(family);
    });
  }

  /* ---------- page building ---------------------------------------------- */

  /** The empty shell for a page: no lines yet, but it reserves their height. */
  function createBox() {
    var box = document.createElement('div');
    box.className = 'mushaf';
    // Glyph codes read as gibberish; reading modes and screen readers take the page's text block
    box.setAttribute('aria-hidden', 'true');
    return box;
  }

  /**
   * Build a page's lines into its box.
   *
   * `at` is which ayah the first word belongs to and how far into it —
   * { s, v, w }. The page data gives glyphs and end-of-ayah marks but no
   * numbers, so the caller counts them once and this carries them forward.
   */
  function fillBox(box, lines, version, basmalah, marks, at, ends) {
    var frag = document.createDocumentFragment();
    // The plain edition's ayah numbers as the Tajweed edition's medallions, in their own face (Quran_Data's tools/build_tajweed_web.py)
    var medal = ends ? Array.from(ends.glyphs) : null, m = 0;
    var s = at ? at.s : 0, v = at ? at.v : 0, w = at ? at.w : 0;

    lines.forEach(function (line) {
      var el = document.createElement('div');
      el.className = 'm-line m-' + line.t;

      /* A surah beginning partway down the page starts its own numbering, and
         every word after it on this page belongs to the new surah. */
      if (line.t === 'surah') { s = line.s; v = 1; w = 0; }

      if (line.t === 'ayah') {
        line[version].split(SEP).forEach(function (word) {
          /* An ayah's closing number, so it can be set apart from the words.
             A marker is a single glyph and no page uses that same code for a
             word, so testing the code is enough to know one. */
          var end = marks && marks.indexOf(word) >= 0;
          var key = s + ':' + v;

          var span = wordSpan(word);
          if (end) span.classList.add('m-end');
          if (end && medal && medal[m]) {
            span.dataset.plain = word;
            span.textContent = medal[m++];
            span.classList.add('m-medal');
            span.style.fontFamily = '"' + familyFor('tjb', ends.page) + '"';
          }

          span.dataset.a = key;
          /* The closing number is drawn, not recited, so it is part of its
             ayah but is never the word being said. */
          if (!end) span.dataset.w = w++;

          el.appendChild(span);
          if (end) { v++; w = 0; }
        });

      } else if (line.t === 'basmalah') {
        el.appendChild(basmalahGlyph(line[version], basmalah, version));

      } else if (line.t === 'surah') {
        /* Every surah is named where it begins, whether that is partway down a
           page or at the top of one. The running head names the page, which is
           a different job: it labels, this announces. */
        {
          var name = document.createElement('span');
          name.className = 'page-label ph-surah';
          name.innerHTML = surahTitle(line.s);
          el.appendChild(name);
        }
      }

      if (el) frag.appendChild(el);
    });

    box.textContent = '';
    box.appendChild(frag);
  }

  /* One printed word. A couple of hundred are drawn as two glyphs with a gap,
     written as a space — the page fonts have no space glyph, so the gap is drawn. */
  var WORD_GAP = '0.04em';

  function wordSpan(word) {
    var s = document.createElement('span');
    s.className = 'm-word';
    var parts = word.split(' ');
    s.textContent = parts[0];
    for (var i = 1; i < parts.length; i++) {
      var gap = document.createElement('i');
      gap.className = 'm-gap';
      gap.style.width = WORD_GAP;
      s.appendChild(gap);
      s.appendChild(document.createTextNode(parts[i]));
    }
    return s;
  }

  /** Drop a page's lines. The shell goes on reserving their height. */
  function emptyBox(box) {
    box.textContent = '';
    box.classList.remove('ready');
    delete box.dataset.version;
    delete box.dataset.pending;
  }

  /** A Basmalah the line carries: v4's one glyph, the surah's own, or Tajweed's four words, in the face that holds them */
  function basmalahGlyph(glyphs, basmalah, version) {
    var run = document.createElement('span');
    run.className = 'm-basmalah-run';
    run.style.fontFamily = '"' + familyFor(version, basmalah.page) + '"';
    glyphs.split(SEP).forEach(function (word, i) {
      var s = document.createElement('span');
      s.className = 'm-word';
      s.textContent = (i ? ' ' : '') + word;
      run.appendChild(s);
    });
    return run;
  }

  /* ---------- which ayah each word belongs to ----------
     The page data names no ayah: it gives words as glyphs and, apart, the
     glyphs that close one. So the numbering is recovered by counting markers
     from where a surah begins. It agrees with surahs.json for all 114. */

  /* Where each page's numbering stands as it opens, and which page each ayah
     begins on. One pass over 604 pages, when the first surah is opened. */
  function ayahIndex(pages, marks, version) {
    var enter = {};                 // page -> { s, v, w } as the page opens
    var began = {};                 // "surah:ayah" -> the page it starts on
    var s = 0, v = 0, w = 0;

    for (var p = 1; p <= 604; p++) {
      enter[p] = { s: s, v: v, w: w };
      var lines = pages[p] || [], mk = marks[p] || '';

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (line.t === 'surah') { s = line.s; v = 1; w = 0; }
        if (line.t !== 'ayah') continue;

        var words = line[version].split(SEP);
        for (var k = 0; k < words.length; k++) {
          var end = mk.indexOf(words[k]) >= 0;
          if (!end) {
            /* An ayah is credited to the page its first word is printed on,
               which is what the reader must turn to when it is recited. */
            if (w === 0 && !began[s + ':' + v]) began[s + ':' + v] = p;
            w++;
          } else { v++; w = 0; }
        }
      }
    }
    return { enter: enter, began: began };
  }

  /* ---------- settling lines against the measure -------------------------- */

  /**
   * Width a line wants, at the size the sheet is currently set in.
   *
   * Measured once and kept as a fraction of the sheet's measure, so the fit
   * never reads back anything it wrote. A line already shrunk measures shrunk,
   * and setting a font size does not re-measure in the same task — so it lost
   * its shrink and overflowed, then got it back, flickering on every frame.
   * Dividing by the factor just applied feeds the fit its own rounding.
   */
  function naturalWidth(line, avail, k) {
    var kept = +line.dataset.nat;
    if (kept > 0 && avail > 0) return kept * avail;

    var words = line.children;
    var w = 0;
    for (var i = 0; i < words.length; i++) w += words[i].getBoundingClientRect().width;
    w /= k || 1;

    /* An inline font-size is only ever a percentage written by the fit below,
       so undoing it gives the width this line would have had unshrunk. Lines
       are built unshrunk, so this is the exact measurement nearly every time. */
    var shrunk = parseFloat(line.style.fontSize);
    if (shrunk > 0) w = w * 100 / shrunk;

    return w;
  }

  /** Remember what a line measured, once every line has been read. */
  function keepWidth(line, w, avail) {
    if (w > 0 && avail > 0 && !line.dataset.nat) line.dataset.nat = w / avail;
  }

  /* The gap a centred line opens between its words — must match .m-short. */
  var CENTRE_GAP = 0.32;

  /**
   * Settle a page's lines: shrink the few drawn wider than the measure, centre
   * the ones short enough. One read pass, writes only where needed.
   */
  function layoutLines(box, centreBelow) {
    var lines = box.querySelectorAll('.m-line.m-ayah');
    if (!lines.length) return false;

    var avail = box.clientWidth;
    if (avail < 10) return false;

    var i, j;

    /* The vertical settings can be cleared before measuring: they move nothing
       sideways. The font size cannot, and that is the whole trick here — see
       naturalWidth below. */
    for (i = 0; i < lines.length; i++) {
      lines[i].style.height = '';
      lines[i].style.lineHeight = '';
    }

    /* A line's height is set in ems, so shrinking one would shorten it and
       pull the page off its fixed line grid. The height every line must keep
       is read once, before anything is shrunk. */
    // Drawn while magnified, the screen's sizes carry the magnifier's scale; the layout's do not
    var k = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1;
    if (!(k > 0)) k = 1;
    var lineHeight = lines[0].getBoundingClientRect().height / k;

    /* The type size is only needed to size a centred line's gaps, and barely
       any line is centred — about 30 of 8807. Resolving a computed style costs
       tens of milliseconds here, because every registered page font takes part
       in the match, so it is left until a line actually asks for it. */
    var em = -1;

    var widths = [];
    for (i = 0; i < lines.length; i++) {
      var w = naturalWidth(lines[i], avail, k);
      /* A page whose font has not painted yet measures as nothing — leave it
         for the caller to retry rather than locking in a bogus layout. */
      if (w <= 0) return false;
      widths.push(w);
    }

    /* Only now are the measurements written down: a write between every pair
       of reads is a reflow a line, and it showed as a 70x build time. */
    for (i = 0; i < lines.length; i++) keepWidth(lines[i], widths[i], avail);

    for (j = 0; j < lines.length; j++) {
      var line = lines[j], width = widths[j];

      if (width > avail) {
        /* A hair under, so rounding cannot put it back over the edge. */
        line.style.fontSize = (avail / width * 99.5) + '%';
        line.style.height = lineHeight + 'px';
        line.style.lineHeight = lineHeight + 'px';
        line.classList.remove('m-short');
        continue;
      }

      line.style.fontSize = '';

      /* Centre a line short of the measure — but only while the gaps centring
         opens still fit. Leaving them out is what used to push a line past the
         sheet: a line at 88% of the measure with ten words needs another 18%
         for its gaps. */
      if (width >= avail * centreBelow) { line.classList.remove('m-short'); continue; }
      if (em < 0) em = parseFloat(getComputedStyle(box).fontSize) || 0;
      var gaps = (line.children.length - 1) * CENTRE_GAP * em;
      line.classList.toggle('m-short', width + gaps <= avail);
    }
    return true;
  }

  /* ---------- page words ----------------------------------------------- */

  var words = {};

  /** A page's words, one per glyph span on its ayah lines; built by scripts/page-words.js. */
  function loadWords(p) {
    if (!words[p]) {
      words[p] = fetch('/data/words/p' + p + '.json')
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .catch(function (err) { delete words[p]; throw err; });
    }
    return words[p];
  }

  /** Put each word's text on its span; a count that disagrees is left alone rather than misplaced. */
  function setWords(box, list) {
    var spans = box.querySelectorAll('.m-ayah .m-word[data-a]');
    if (spans.length !== list.length) return false;
    for (var i = 0; i < spans.length; i++) spans[i].dataset.t = list[i];
    return true;
  }

  global.Mushaf = {
    surahGlyph  : surahGlyph,
    surahTitle  : surahTitle,
    hasFont     : hasFont,
    ayahIndex   : ayahIndex,
    createBox   : createBox,
    fill        : fillBox,
    empty       : emptyBox,
    loadPageFont: loadPageFont,
    prepareFonts: prepareFonts,
    layout      : layoutLines,
    loadWords   : loadWords,
    setWords    : setWords,
  };

}(window));
