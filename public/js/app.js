$(function () {
  // ChatGPT adds where to return to on every link a card opens; the reader's address keeps none of it
  if (/[?&]redirectUrl=/.test(location.search)) {
    var clean = new URLSearchParams(location.search);
    clean.delete('redirectUrl');
    history.replaceState(history.state, '', location.pathname + (clean.toString() ? '?' + clean : '') + location.hash);
  }
  var quran = null, mushaf = null;
  var surah = null, page = null;
  var io = null, surahPages = [];
  /* Which ayah every word belongs to, and which page each ayah opens on.
     Built once from the page data — see Mushaf.ayahIndex. */
  var ayahs = null;

  // Arabic or English: the page's own two; any other language rides on the English (see i18n.js)
  var lang  = I18n.lang() === 'ar' ? 'ar' : 'en';
  /* The reader sets the Madinah Mushaf in QCF v4 (the 1441 printing), from
     mushaf-v4.json, or its Tajweed edition (mushaf-tj.json) when the reader
     turns that on. */
  var VERSION = Store.get('quran-tajweed') === 'on' ? 'tj' : 'v4';
  /* Tajweed's fonts are coloured, a palette for light pages and one for dark:
     the dark one is named for every page's face at once, the first time the edition is drawn */
  function darkPalette() {
    if (document.getElementById('tj-palette')) return;
    var faces = [];
    for (var f = 1; f <= 604; f++) faces.push('"QCF-tj-' + f + '"');
    $('<style id="tj-palette">').text('@font-palette-values --tj-dark { font-family: ' + faces.join(', ') + '; base-palette: 1; }' +
      'body.dark-mode .mushaf, body.dark-mode .r-tj-word { font-palette: --tj-dark; }').appendTo('head');
  }
  if (VERSION === 'tj') darkPalette();
  var PAGES = 604;
  var MODES = ['pages', 'spread'];
  /* Two facing pages need room. --spread-min states how much; querying its
     complement rather than a second breakpoint means there is no width where
     both this and the phone layout apply, and none where neither does. */
  var phoneLayout = window.matchMedia('(max-width: ' +
    (parseInt(getComputedStyle(document.documentElement)
      .getPropertyValue('--spread-min')) || 900) + 'px)');

  // Facing pages need a screen wider than it is tall; an upright tablet reads one large page instead
  var portrait = window.matchMedia('(orientation: portrait)');

  /* What the reader chose, and what the screen can show: they part company on
     a narrow screen, and the choice is what survives. */
  var wantMode = Store.get('quran-mode') ||
                 (phoneLayout.matches ? 'pages' : 'spread');
  var mode = 'pages';

  /* Open where there is room, shut on a phone where it would cover the page.
     Not remembered: restoring it open on a reader who shut it is rude. */
  var sideOpen = !phoneLayout.matches;
  var narrow = phoneLayout.matches;
  var tall = portrait.matches;

  /* ---------- helpers ---------- */

  /* Analytics, if any is loaded. Every surah has its own url, so only the
     reading mode needs an event. All of it goes through here. */
  function track(name, data) {
    if (window.umami) try { window.umami.track(name, data); } catch (e) {}
  }

  var title = function (s) { return lang === 'ar' ? 'سورة ' + s.name : T('', 'Surah {name}', { name: s.en }); };

  /** Which juz a page falls in. The boundaries are not evenly spaced — juz 7
      opens on page 121, juz 11 on 201 — so they come from the data. */
  function juzOfPage(p) {
    var starts = mushaf.juzPages;
    for (var j = starts.length - 1; j >= 0; j--) if (p >= starts[j]) return j + 1;
    return 1;
  }

  /** The surah a page is headed by: the one its first line belongs to. Where a
      second surah opens further down, the break itself is what names it — the
      head must not claim the whole page for a surah that starts halfway. */
  function surahOfPage(p) {
    for (var i = 0; i < quran.length; i++) {
      if (quran[i].from <= p && p <= quran[i].to) return quran[i];
    }
    return null;
  }

  /**
   * Turn to a page and put it at the top of the screen. A page already built
   * is scrolled to; one in another surah opens that surah at it: the one named,
   * since two may share the page, or else the first on it.
   */
  function goToPage(p, id) {
    p = Math.min(PAGES, Math.max(1, parseInt(p) || 0));
    if (!p) return;
    // The page asked for, and the one after it, before anything is laid out
    Leaves.warm(mode === 'spread' ? [] : [p, p + 1]);
    var el = document.querySelector('.page-section[data-page="' + p + '"]');
    if (mode === 'spread') {
      var facing = document.querySelector('.page-section[data-page="' + (Leaves.spreadStart(p) + 1) + '"]');
      if (el && facing) { Leaves.showSpread(p); return; }
    } else if (el) {
      /* Across the page on a phone, down it everywhere else. */
      if (!Pager.go(p)) el.scrollIntoView({ block: 'start' });
      setPage(p);
      return;
    }
    var s = (id && surahById(id)) || surahOfPage(p);
    if (s) visit(s, p);
  }

  /** Turn to an ayah, in its own surah, and flash it. */
  function goToAyah(id, v) {
    var key = id + ':' + v, p = ayahs.began[key];
    if (surah && surah.id === id) goToPage(p);
    else visit(surahById(id), p);
    Flash.ayah(key);
  }

  /** One page at a time, or one spread. */
  /* Turning counts from the page asked for, not the one the observer last
     reported: mid-animation it writes whatever section is passing. */
  var wanted = null;
  var wantedTimer = null;

  /* Held only while a turn is in flight. If the page asked for never arrives,
     holding on would silence every later report, so it lets go by itself. */
  function wantPage(p) {
    wanted = p;
    if (wantedTimer) clearTimeout(wantedTimer);
    wantedTimer = setTimeout(function () { wanted = null; }, 1200);
  }

  function settled() {
    wanted = null;
    if (wantedTimer) { clearTimeout(wantedTimer); wantedTimer = null; }
  }

  function turn(dir) {
    var from = wanted === null ? page : wanted;
    var step = dir * (mode === 'spread' ? 2 : 1);
    var to = Math.min(604, Math.max(1, from + step));
    if (to === from) return;
    wantPage(to);
    goToPage(to);
  }

  /** The surah a /surah/N/ url names, if the url names one. */
  /* The url alone, with no need for the surah index — which is still being
     fetched when the reader is first laid out, so surahFromPath() answers null
     there whatever the address says. */
  function pathHasSurah() {
    return /^\/(surah\/\d+(\/ayah\/\d+)?|juz\/\d+)\/?$/.test(I18n.here());
  }

  /** The first page of the juz a /juz/N/ url names, if it names one. */
  function juzPageFromPath() {
    var m = /^\/juz\/(\d+)\/?$/.exec(I18n.here());
    return (m && mushaf && mushaf.juzPages[+m[1] - 1]) || null;
  }

  /* On a shared page the juz opens with the surah that starts there (juz 26, Al-Ahqaf) */
  function surahOfJuz(page) {
    return quran.find(function (s) { return s.from === page; }) || surahOfPage(page);
  }

  function surahFromPath() {
    var m = /^\/surah\/(\d+)(?:\/ayah\/\d+)?\/?$/.exec(I18n.here());
    return m && quran ? surahById(+m[1]) : null;
  }

  /** The pages a surah runs over — always a contiguous run. */
  function surahById(id) {
    return quran.find(function (s) { return s.id === id; }) || null;
  }

  function pagesOf(s) {
    var out = [];
    for (var p = s.from; p <= s.to; p++) out.push(p);
    return out;
  }

  /* ---------- boot ---------- */

  function init() {
    /* Which shell this is, where CSS can see it: app-only styling belongs in
       the one stylesheet under body[data-shell="android"]. */
    if (Offline.native()) $('body').attr('data-shell', 'android');

    I18n.start();
    applyLang();
    Settings.start();
    Offline.apply(Offline.on());
    applyMode(wantMode, true);   // the choice, not the fallback derived from it

    /* A phone opens on the index, since one screen should ask which surah —
       unless a surah was asked for, which is a request to read it. */
    if (narrow) sideOpen = !pathHasSurah();
    setSidebar(sideOpen, true);

    /* Only two files: the 8 KB surah index and the page layout. quran.json is
       not loaded — its verse text is Unicode, which the mushaf fonts cannot
       render, so 1.6 MB of it would be parsed and never used. */
    $.when($.getJSON('/data/surahs.json'), $.getJSON('/data/mushaf-' + VERSION + '.json'))
      .done(function (q, m) {
        quran  = q[0];
        mushaf = m[0];
        ayahs  = Mushaf.ayahIndex(mushaf.pages, mushaf.marks || {}, VERSION);
        /* Worked out from where the surah starts, not from a table: the one
           that used to live here had At-Tur in the wrong juz. */
        quran.forEach(function (s) { s.juz = juzOfPage(s.from); });
        SurahList.build();

        /* Page 1's font carries the Basmalah that every surah opening needs, so
           it is fetched up front and pinned against eviction. */
        Mushaf.loadPageFont(VERSION, mushaf.basmalah.page, true);

        /* A /surah/N/ page names the surah outright; otherwise pick up where
           the reader left off. A first visit has neither, so the index opens
           and waits — which surah to begin with is theirs to choose. */
        var saved = +Store.get('quran-last-page') || null;

        /* A reload of the juz being read carries on from the page reached in it;
           arriving from elsewhere starts at its first page. */
        var juzPage = juzPageFromPath();
        if (juzPage) {
          var juzEnd = (mushaf.juzPages[mushaf.juzPages.indexOf(juzPage) + 1] || 605) - 1;
          if (saved && saved >= juzPage && saved <= juzEnd) open(surahOfPage(saved), saved);
          else open(surahOfJuz(juzPage), juzPage);
          return;
        }

        var last = +Store.get('quran-last-surah');
        var fromUrl = surahFromPath();
        var found = fromUrl ||
                    (last && surahById(last));
        if (found) {
          /* The remembered page belongs to the remembered surah: a reload of it,
             or coming back to it, carries on there. A link to a different surah
             starts it at the top, since that page would leave the reader looking at nothing.
             A link to an ayah (/surah/2/ayah/255, or /surah/2/?ayah=255 as older
             links have it) opens at the page it starts on, whatever was being read
             before, and flashes it as a search does; the address is left as the surah's. */
          var inPath = /\/ayah\/(\d+)/.exec(location.pathname);
          var asked = fromUrl && +(inPath ? inPath[1] : new URLSearchParams(location.search).get('ayah'));
          var ayahAt = asked && ayahs.began[found.id + ':' + asked];
          var here = found.id === last && saved >= found.from && saved <= found.to;
          open(found, ayahAt || (here ? saved : null));
          if (ayahAt) Flash.ayah(found.id + ':' + asked);
          if (asked) history.replaceState(history.state, '', I18n.to('/surah/' + found.id + '/'));
        } else {
          $('.welcome-dots').remove();
          $('.welcome-note').html(
            '<span class="lang-ar">اختر سورة من الفهرس للبدء</span>' +
            '<span class="lang-en">Choose a surah from the index to begin</span>');
          setSidebar(true, true);
        }
        // readqurantoday.com/#ai opens the AI panel, as a link to share; after the surah, which closes panels
        if (location.hash === '#ai') Panels.show('ai');
      })
      .fail(function () {
        /* The splash would otherwise sit there loading for ever. */
        $('.welcome-dots').remove();
        $('.welcome-note').html(
          '<span class="lang-ar">تعذّر تحميل المصحف. تحقّق من اتصالك ثم أعد المحاولة.</span>' +
          '<span class="lang-en">The mushaf could not be loaded. Check your connection and try again.</span>');
        $('<button class="welcome-retry">' +
          '<span class="lang-ar">إعادة المحاولة</span>' +
          '<span class="lang-en">Try again</span></button>')
          .on('click', function () { location.reload(); })
          .appendTo('.welcome-card');
        $('#surah-list').html('<div class="no-data-msg">' +
          '<span class="lang-ar">تعذّر تحميل الفهرس</span>' +
          '<span class="lang-en">The index could not be loaded</span></div>');
      });
  }

  /* The page's own words follow I18n; what the script wrote is written again. */
  function applyLang() {
    Turners.fit();  // the turners' names change length with the language
    lang = I18n.lang() === 'ar' ? 'ar' : 'en';
    Settings.say();

    /* The download list is built as a string, so its names and its labels are
       in whichever language it was built in. Open, it has to be built again. */
    if (Listen.showing()) Listen.render();
  }

  /* The reading history: reads.js */
  var reads = Reads.init({
    pages     : PAGES,
    surah     : function () { return surah; },
    quran     : function () { return quran; },
    lang      : function () { return lang; },
    visit     : visit,
    setSidebar: setSidebar,
  });

  // quiet: shown as the page loads, with no entrance, so its contents count as painted
  function setSidebar(on, quiet) {
    sideOpen = on;
    $('#sidebar').toggleClass('quiet', !!quiet).toggleClass('hidden', !on);
    $('#overlay').prop('hidden', !on);
    /* Opening the index is leaving the page, so the page's chrome goes with
       it rather than waiting underneath to be found again on the way back. */
    if (on) showChrome(false);
    shellBars();
  }

  /* Not the same question as the page's own chrome: the index is a screen of
     things to press, and only the page being read wants the bars gone. */
  /* Back means the index, not history: a reader who arrived by a link has
     nothing behind them. Returns whether it dealt with the press. */
  window.QuranBack = function () {
    if (!phoneLayout.matches || sideOpen || !surah) return false;
    setSidebar(true);
    return true;
  };

  function shellBars() {
    var on = $('body').hasClass('chrome-on') || sideOpen;
    if (window.QuranShell && QuranShell.chrome) {
      try { QuranShell.chrome(on); } catch (e) { /* older shell */ }
    }
  }

  /* The top bar on a phone: the way back, and what is being read. Not there
     until asked for, since anything permanent is taken from the page. */
  function showChrome(on) {
    $('body').toggleClass('chrome-on', !!on);
    // The player comes with the bars on a phone, held word or not, as in the app
    if (on && phoneLayout.matches && surah && window.Recite && Recite.dock) Recite.dock();
    $('#page-bar').attr('aria-hidden', on ? 'false' : 'true');

    /* The phone's own bars belong to the same moment as ours: away while the
       page is being read, back when it is tapped — and back for the index too,
       which shellBars() is the one to decide. */
    shellBars();
  }

  function nameChrome() {
    $('#page-bar-name').text(surah ? (lang === 'ar' ? surah.full : surah.en) : '');
  }

  /* ---------- rendering ---------- */

  /* Hand the recitation a surah, with what it needs to follow the reader. Also
     used when a word from a neighbouring surah is clicked on a shared page or a
     spread's facing page: the recitation moves to that surah, the pages stay. */
  function recite(s) {
    return Recite.open(s, {
      currentPage: function () { return page; },
      goToPage: function (p) { goToPage(p, s.id); },
      /* Where an ayah is printed. An ayah that opens a page is what the
         reader must be turned to when it is reached. */
      ayahPage: function (v) { return ayahs && ayahs.began[s.id + ':' + v]; },
      switchSurah: function (id) {
        var other = quran && surahById(id);
        return other ? recite(other) : Promise.resolve(false);
      }
    }).then(function (has) {
      $('body').toggleClass('is-reciting', !!has);
      return !!has;
    });
  }

  /* `startAt` rather than `goToPage`: that name shadowed the goToPage()
     function for this whole body, and the recitation threw on the first turn. */
  function open(s, startAt) {
    surah = s;
    Store.set('quran-last-surah', s.id);
    $('body').addClass('is-reading');

    $('.surah-item').removeClass('active')
      .filter('[data-id="' + s.id + '"]').addClass('active')
      .each(function () { this.scrollIntoView({ block: 'nearest' }); });

    nameChrome();

    surahPages = pagesOf(s);
    if (mode === 'spread') {
      if (surahPages[0] % 2 === 0) surahPages.unshift(surahPages[0] - 1);
      if (surahPages[surahPages.length - 1] % 2 && surahPages[surahPages.length - 1] < 604) {
        surahPages.push(surahPages[surahPages.length - 1] + 1);
      }
    }

    /* Every page's face at once: one re-shape now, rather than two at every turn. */
    Mushaf.prepareFonts(VERSION, surahPages);

    var container = document.getElementById('ayahs-container');
    container.innerHTML = '';
    container.style.setProperty('--m-base', mushaf.fit.body[VERSION]);

    if (!surahPages.length) {
      container.innerHTML = '<div class="no-data-msg">نص هذه السورة غير متوفر</div>';
      return;
    }

    /* A mushaf page is shown whole, so a page shared with a neighbouring surah
       carries that surah's lines too — exactly as the printed page does. */
    surahPages.forEach(function (p) { container.appendChild(Sheet.make(p)); });

    $('#welcome-screen').prop('hidden', true);
    $('#reading-area').prop('hidden', false);

    var idx = quran.indexOf(s);
    $('#btn-prev-surah').prop('disabled', idx <= 0);
    $('#btn-next-surah').prop('disabled', idx >= quran.length - 1);

    // Straight to the page asked for: a page only passed through is not one read
    var first = surahPages.indexOf(startAt) >= 0 ? startAt : surahPages[0];
    setPage(mode === 'spread' ? Leaves.spreadStart(first) : first);

    /* The whole surah, not only the pages that happen to be looked at:
       someone who opens Al-Baqarah before a flight means all forty-eight
       pages of it. Quiet, and only when offline reading is switched on. */
    if (Offline.on()) Offline.keep(pagesOf(s));

    /* Offer this surah's recitation, if there is one. The bar appears only
       where a recording exists, and nothing plays until it is asked for. */
    var reciting = window.Recite ? recite(s) : null;

    if (mode === 'spread') {
      Leaves.showSpread(first);
      document.getElementById('content-area').scrollTo({ top: 0, behavior: 'auto' });
    } else {
      watchPages();
      Leaves.watch();

      var area = document.getElementById('content-area');
      var start = document.querySelector('.page-section[data-page="' + first + '"]');

      /* On a phone the pages are a row moved by a transform, so both of these
         are the pager's business; elsewhere they are the scroller's. */
      if (!Pager.go(first)) {
        // Arrived at, not travelled to: the area scrolls smoothly, which here would run through every page between
        if (first !== surahPages[0]) start.scrollIntoView({ block: 'start', behavior: 'instant' });
        else area.scrollTo({ top: 0, behavior: 'instant' });
      }
      /* The page being opened is hydrated outright rather than waiting on the
         observer, so the reader never lands on a blank sheet. */
      Leaves.hydrate(start);
    }

    /* The sheets have their width the moment they are in the document — it
       comes from CSS, not from the words in them — so measure now rather than
       waiting on a frame that a backgrounded tab may never run. */
    Turners.measure();

    /* Resolves true once the timings are in and false where this surah has no
       recording, for callers that mean to start it playing straight away. */
    return reciting;
  }

  // --- the address: the surah on show, and in the history entry the page reached in it ---

  var placeTimer = null;

  /** Note the page being read in the history entry, for Back and Forward to return to. */
  function keepPlace() {
    clearTimeout(placeTimer);
    placeTimer = null;
    if (surah && page) history.replaceState({ surah: surah.id, page: page }, '');
  }

  // Once the reader rests on a page: browsers refuse many of these in a row
  function keepPlaceSoon() {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(keepPlace, 400);
  }

  /** Open a surah the reader has moved to, and say so in the address. */
  function visit(s, startAt, path) {
    keepPlace();
    var reciting = open(s, startAt);
    var address = I18n.to(path || '/surah/' + s.id + '/');
    var how = address === location.pathname ? 'replaceState' : 'pushState';
    history[how]({ surah: s.id, page: page }, '', address);
    return reciting;
  }

  /* Settle the built pages against the room they now have, once a frame: a
     debounce is reset by every drag event, so the fit never ran at all. */
  function refitPages() {
    /* In the handler, not next frame: a resize can arrive after that frame's
       callbacks, and the line springs past the sheet and snaps back. */
    var vh = window.innerHeight;
    document.querySelectorAll('#ayahs-container .mushaf.ready').forEach(function (box) {
      /* Only the sheets on or near the screen. A long surah keeps several
         pages built at once, and measuring every one of them on every event is
         the cost that made deferring look necessary in the first place. */
      var r = box.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 2) return;
      Mushaf.layout(box, mushaf.fit.centreBelow[box.dataset.version] || 0.92);
    });
    Turners.measure();
    /* The word being recited is marked on a span a refit may have rebuilt. */
    if (window.Recite) Recite.repaint();
  }

  /* Which sheet is in view — handed to the browser instead of measured on
     every scroll event, so scrolling stays free of layout work. */
  function watchPages() {
    if (io) io.disconnect();
    if (!window.IntersectionObserver) return;

    io = new IntersectionObserver(function (entries) {
      // Turning leaves, the pager says where the reader is; a neighbour glimpsed mid-turn overwrote it
      if (Pager.paging()) return;
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var seen = parseInt(e.target.getAttribute('data-page'));
        /* A turn is in flight: the pages sliding past are not where the reader
           is going, and the observer's reports undid the click. */
        if (wanted !== null && seen !== wanted) return;
        if (wanted === seen) settled();
        setPage(seen);
      });
    }, { root: document.getElementById('content-area'), rootMargin: '-15% 0px -70% 0px' });

    document.querySelectorAll('#ayahs-container .page-section').forEach(function (el) {
      io.observe(el);
    });
  }

  /* The single page last read. A spread is kept by its first page, so turning a
     tablet upright again would land a page early; this puts the reader back on the one they left. */
  var singlePage = null;
  function pageToReopen() {
    if (mode === 'pages' && singlePage && Leaves.spreadStart(singlePage) === Leaves.spreadStart(page)) {
      return singlePage;
    }
    return page;
  }

  function setPage(p) {
    p = parseInt(p);
    if (!p) return;
    page = p;
    if (mode === 'pages') singlePage = p;
    Store.set('quran-last-page', p);
    reads.log(mode === 'spread' ? [p, p + 1] : [p]);
    keepPlaceSoon();
    /* Nothing before page 1 or after 604, so the turner that would go nowhere
       is taken away rather than left to do nothing. */
    var step = mode === 'spread' ? 2 : 1;
    var first = mode === 'spread' ? Leaves.spreadStart(page) : page;
    $('#btn-page-prev').toggleClass('gone', first <= 1);
    $('#btn-page-next').toggleClass('gone', first + step > 604);
    Leaves.warmNeighbours();
  }

  /**
   * How the pages are laid out.
   *   pages   one sheet after another, scrolled
   *   spread  two facing pages at a time, turned two at a time
   */
  function applyMode(m, quiet) {
    wantMode = MODES.indexOf(m) >= 0 ? m : 'pages';
    /* quiet is the restore at boot and the recompute on resize. Storing then
       would freeze the screen-size default as though it were chosen, and a
       reader who moved to a bigger screen would never be offered the spread. */
    if (!quiet) Store.set('quran-mode', wantMode);

    /* A spread the screen cannot hold is dropped, not squeezed: the reader
       gets one whole page. The choice is kept, so widening the window — or
       turning the phone — brings the spread back without asking again. */
    var noSpread = phoneLayout.matches || portrait.matches;
    mode = (wantMode === 'spread' && noSpread) ? 'pages' : wantMode;
    /* Which key turns a page depends on the mode, and so does whether the text
       size can do anything -- both are said in the interface, so both are
       said again whenever the mode changes. */
    setTimeout(Settings.say, 0);

    if (magnify) magnify.reset();
    $('body').attr('data-mode', mode).toggleClass('no-spread', noSpread);
    var name = { ar: { pages: 'صفحة واحدة', spread: 'صفحتان' },
                 en: { pages: 'One page', spread: 'Two pages' } };
    $('#btn-mode').attr('data-tip-ar', 'طريقة العرض — ' + name.ar[mode])
                  .attr('data-tip-en', 'Reading mode — ' + name.en[mode]);
    Settings.say();
    /* quiet is the restore on boot; only a deliberate switch is worth an event. */
    if (!quiet) track('reading-mode', { mode: mode });
    /* The page list itself differs by mode — a spread needs its facing page,
       which may belong to the surah next door. */
    if (!quiet && surah) open(surah, pageToReopen());
  }

  // --- the parts of the page, each in its own file ---

  Settings.init({
    mode   : function () { return mode; },
    version: function () { return VERSION; },
    refit  : refitPages,
  });

  Turners.init({ mode: function () { return mode; } });

  Sheet.init({
    data       : function () { return mushaf; },
    quran      : function () { return quran; },
    surahOfPage: surahOfPage,
    juzOfPage  : juzOfPage,
  });

  SurahList.init({
    quran      : function () { return quran; },
    juzPages   : function () { return mushaf.juzPages; },
    surahOfPage: surahOfPage,
  });

  Saved.init({
    surah      : function () { return surah; },
    surahById  : surahById,
    title      : title,
    visit      : visit,
    closePanels: function () { Panels.show(null); },
  });

  Panels.init({
    lang    : function () { return lang; },
    sideOpen: function () { return sideOpen; },
    track   : track,
  });

  LangMenu.init({
    changed: function () {
      applyLang();
      if (window.Recite) Recite.relabel();
      if (surah) open(surah, page);
    },
  });

  /* ---------- events ---------- */

  $('#sidebar-handle').on('click', function () { setSidebar(!sideOpen); });

  /* Tabs inside the drawer. The index is what most visits want, so it opens
     there and the settings are one tap away rather than buried. */
  $('.drawer-tab').on('click', function () {
    var pane = $(this).data('pane');
    $('.drawer-tab').removeClass('on');
    $(this).addClass('on');
    // The attribute too: reading modes ignore the stylesheet and would lift a closed pane
    $('.drawer-pane').removeClass('on picked').prop('hidden', true)
      .filter('[data-pane="' + pane + '"]').addClass('on picked').prop('hidden', false);
    /* 114 rows and the list of reciters, built the first time they are asked
       for rather than on every load. */
    if (pane === 'listen') Listen.render();
    if (pane === 'history') reads.show();
  });

  /* A tap on the page shows the bar or takes it away. Only where there is no
     chrome already, and not on a word: a word belongs to the recitation. */
  $('#ayahs-container').on('click', function (e) {
    if (!phoneLayout.matches) return;
    /* Words included: on a touch screen a tap no longer opens the player
       — holding does — so a word is simply part of the page. */
    if ($(e.target).closest('.page-ribbon, .page-label').length) return;
    showChrome(!$('body').hasClass('chrome-on'));
  });

  /* The same three things opening a surah does: go there, say so in the url,
     and give the page the room back. */
  $('#juz-list').on('click', '.juz-item', function (e) {
    e.preventDefault();
    var page = +$(this).data('page');
    visit(surahOfJuz(page), page, '/juz/' + $(this).data('juz') + '/');
    setSidebar(false);
  });

  $('#btn-to-index').on('click', function () { setSidebar(true); });

  document.addEventListener('recite:opened', function () {
    if (phoneLayout.matches) showChrome(true);
  });

  $('#btn-mode').on('click', function () {
    applyMode(MODES[(MODES.indexOf(wantMode) + 1) % MODES.length]);
  });

  /* The palette by the page is the switch: a click turns Tajweed on, another back to the plain
     mushaf, in place, as the app does — the other edition's data, and the pages being read
     drawn again in it where the reader is. What a colour means is shown on the word clicked
     (recite.js, tajweedCard). */
  var switching = false;
  function showEdition() {
    $('body').toggleClass('tajweed-on', VERSION === 'tj');
    $('#btn-legend').attr('aria-pressed', String(VERSION === 'tj'));
    if (VERSION !== 'tj') $('#tajweed-legend').prop('hidden', true);
    if (window.Recite && Recite.edition) Recite.edition();
  }
  function setTajweed(on) {
    var want = on ? 'tj' : 'v4';
    if (want === VERSION || switching) return;
    switching = true;
    Store.set('quran-tajweed', on ? 'on' : 'off');
    $.getJSON('/data/mushaf-' + want + '.json').done(function (data) {
      VERSION = want;
      if (VERSION === 'tj') darkPalette();
      mushaf = data;
      ayahs = Mushaf.ayahIndex(mushaf.pages, mushaf.marks || {}, VERSION);
      Mushaf.loadPageFont(VERSION, mushaf.basmalah.page, true);
      showEdition();
      Offline.refill();
      Settings.showValues();
      if (surah) open(surah, pageToReopen());
    }).always(function () { switching = false; });
  }
  showEdition();
  $('#btn-legend').on('click', function () { setTajweed(VERSION !== 'tj'); });

  /* Held, the dock's Tajweed shows what the colours mean, as the app's long press does */
  var legendHold = null;
  $(document).on('pointerdown', '.r-dock-tajweed', function () {
    legendHold = setTimeout(function () { legendHold = 'shown'; $('#tajweed-legend').prop('hidden', false); }, 500);
  }).on('pointerup pointercancel pointerleave', '.r-dock-tajweed', function () {
    if (legendHold !== 'shown') clearTimeout(legendHold);
  });
  // The player asks for the switch; the tap that ends a hold was the hold's, and switches nothing
  document.addEventListener('tajweed:toggle', function () {
    if (legendHold === 'shown') { legendHold = null; return; }
    setTajweed(VERSION !== 'tj');
  });
  $('#btn-close-legend').on('click', function () { $('#tajweed-legend').prop('hidden', true); });

  $('#btn-mode-corner').on('click', function () { $('#btn-mode').trigger('click'); });
  $('#btn-bar-meaning').on('click', function () { if (window.Recite && Recite.meaning) Recite.meaning(); });
  $('#btn-video-corner, #btn-bar-video').on('click', function () { makeFromPage('/video/'); });

  /* The ayahs of the open surah that begin on this page; a page inside one long ayah gives that ayah */
  function pageAyahs() {
    if (!surah || !ayahs || !page) return null;
    var from = 0, to = 0;
    for (var v = 1; v <= surah.v; v++) {
      var p = ayahs.began[surah.id + ':' + v];
      if (p === page) { if (!from) from = v; to = v; } else if (p > page) break;
    }
    if (!from) {
      var at = ayahs.enter[page];
      from = to = at && at.s === surah.id ? Math.max(1, at.v) : 1;
    }
    return { from: from, to: to };
  }

  // The video maker opens on this page's ayahs in a new tab, in the reciter last chosen
  function makeFromPage(path) {
    var range = pageAyahs();
    if (!range) return;
    var q = 'surah=' + surah.id + '&from=' + range.from + '&to=' + range.to;
    if (path === '/video/') {
      var r = Store.get('quran-recitation');
      if (r) q += '&reciter=' + encodeURIComponent(r);
    }
    // A new tab keeps the reader where it is; where none can open, the same tab
    var tab = window.open(path + '?' + q, '_blank');
    if (!tab) location.href = path + '?' + q;
  }

  /* The other edition is other data and other fonts: the page is read again in it, where the reader was */
  $('#btn-tajweed').on('click', function () { setTajweed(VERSION !== 'tj'); });

  /* A language's words arrive after the page is built: what the script wrote is relabelled in place. */
  document.addEventListener('ui:lang', function () {
    applyLang();
    if (window.Recite) Recite.relabel();
    Sheet.relabel();
  });

  $('#overlay').on('click', function () {
    Panels.show(null);
    if (sideOpen) setSidebar(false);
  });

  $(document).on('click', '.surah-item', function (e) {
    var s = surahById(+$(this).data('id'));
    if (!s) return;
    /* Let the browser have it for a new tab or a middle click — those are the
       reader asking for a second copy, not for this one to change. */
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.which === 2) return;
    e.preventDefault();
    visit(s);
    setSidebar(false);      // the index has done its job — give the page the room
  });

  /* Back and forward move between surahs rather than out of the app. */
  window.addEventListener('popstate', function (e) {
    if (!quran) return;
    /* Back out of a surah on a phone is the index, which is the whole screen
       here. The shell's back button walks this same history. */
    if (phoneLayout.matches && !pathHasSurah()) { setSidebar(true); return; }

    var was = e.state || {}, juzPage = juzPageFromPath();
    var s = (was.surah && surahById(was.surah)) || (juzPage ? surahOfJuz(juzPage) : surahFromPath());
    if (s) open(s, was.page || juzPage);
  });

  $('#btn-page-prev').on('click', function () { turn(-1); });
  $('#btn-page-next').on('click', function () { turn(1); });

  $('#btn-prev-surah').on('click', function () { step(-1); });
  $('#btn-next-surah').on('click', function () { step(1); });

  function step(d) {
    var i = quran.indexOf(surah) + d;
    if (quran[i]) visit(quran[i]);
  }

  /* Into the next surah, or back onto the last page of the one before — the
     leaf the reader would have turned back onto, not a jump over the surah. */
  function crossTo(d) {
    var i = quran.indexOf(surah) + d;
    var s = quran[i];
    if (s) visit(s, d < 0 ? s.to : null);
  }

  /* Search over the index: search.js. Folding a name to its bare letters is its, and the ayah search's too */
  var bare = Search.init({
    pages     : PAGES,
    quran     : function () { return quran; },
    ayahs     : function () { return ayahs; },
    surahRow  : SurahList.row,
    goToAyah  : goToAyah,
    setSidebar: setSidebar,
  });

  $('#search-results').on('click', '.jump-row', function () {
    goToPage(+$(this).data('page'));
    setSidebar(false);
  });

  // A button reached with Tab is Space's to press; one merely clicked before is not
  function reachedByKey(el) {
    try { return el.matches('button:focus-visible, a:focus-visible, [tabindex]:focus-visible'); } catch (e) { return false; }
  }

  $(document).on('keydown', function (e) {
    if ($(e.target).is('input, textarea, select, [contenteditable]')) return;
    // Alt+Left is the browser's Back, Ctrl+- its zoom
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    /* The arrows follow the way the page moves, as the turn buttons do: one
       page stacks and scrolls, so down is next; a spread turns sideways, and
       the mushaf reads right to left, so left is next. */
    var vertical = mode !== 'spread';
    var next = vertical ? 'ArrowDown' : 'ArrowLeft';
    var prev = vertical ? 'ArrowUp' : 'ArrowRight';
    if (e.key === next || e.key === 'PageDown') { e.preventDefault(); turn(1); }
    else if (e.key === prev || e.key === 'PageUp') { e.preventDefault(); turn(-1); }
    else if (e.key === ' ' && window.Recite && Recite.available() && !reachedByKey(e.target)) {
      /* The page scrolls on space by default, which is the one thing a reader
         following a recitation does not want it to do. */
      e.preventDefault();
      Recite.toggle();
    }
    // By the key's place, so it works on an Arabic layout too
    else if (e.code === 'KeyF' && !$('body').hasClass('no-fullscreen')) $('#btn-fullscreen').trigger('click');
    else if (e.key === 'Escape') { Panels.show(null); magnify.reset(); }
    // The text size shows only on one page; in a spread it would change unseen and surprise later
    else if ((e.key === '+' || e.key === '=') && mode !== 'spread') Settings.bigger();
    else if (e.key === '-' && mode !== 'spread') Settings.smaller();
    else if (e.key === '0') { Settings.wholePage(); magnify.reset(); }   // back to a whole page
  });

  /* Dragging the sheet, magnifying a spread and the zoom rail: zoom.js */
  var magnify = Zoom.init({
    mode      : function () { return mode; },
    sideOpen  : function () { return sideOpen; },
    setSidebar: setSidebar,
  });

  /* Scrolling is the reader getting on with it, so the index steps aside.
     Watches the gesture, not the scroll: opening a surah scrolls too. */
  (function () {
    var area = document.getElementById('content-area');
    function dismiss() { if (sideOpen) setSidebar(false); }
    area.addEventListener('wheel', dismiss, { passive: true });
    area.addEventListener('touchmove', dismiss, { passive: true });
  }());

  $(window).on('resize', function () {
    magnify.reset();
    var was = narrow, wasTall = tall;
    narrow = phoneLayout.matches;
    tall = portrait.matches;
    if (was !== narrow || wasTall !== tall) {
      setSidebar(false);
      /* Crossing the threshold takes the room a spread needs, or hands it
         back. Recomputed quietly — the reader did not ask for this. */
      applyMode(wantMode, true);
      /* Reopened either way: crossing this line swaps the axis the pages are
         laid on, and the observers are told the axis when they are made. */
      if (surah) open(surah, pageToReopen());
    }
    refitPages();
  });

  Ayahs.init({ fold: bare });

  Listen.init({
    lang : function () { return lang; },
    title: title,
    quran: function () { return quran; },
    surah: function () { return surah; },
    visit: visit,
  });

  Pager.init({
    phone  : function () { return phoneLayout.matches; },
    mode   : function () { return mode; },
    setPage: setPage,
    crossTo: crossTo,
  });

  Offline.init({
    version   : function () { return VERSION; },
    lang      : function () { return lang; },
    surah     : function () { return surah; },
    pagesOf   : pagesOf,
    showValues: Settings.showValues,
    syncTips  : Settings.say,
  });

  Leaves.init({
    version : function () { return VERSION; },
    data    : function () { return mushaf; },
    ayahs   : function () { return ayahs; },
    mode    : function () { return mode; },
    page    : function () { return page; },
    fitted  : Turners.measure,
    settled : settled,
    setPage : setPage,
  });

  Pager.start();
  init();
});
