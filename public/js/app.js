$(function () {
  // ChatGPT adds where to return to on every link a card opens; the reader's address keeps none of it
  if (/[?&]redirectUrl=/.test(location.search)) {
    var clean = new URLSearchParams(location.search);
    clean.delete('redirectUrl');
    history.replaceState(history.state, '', location.pathname + (clean.toString() ? '?' + clean : '') + location.hash);
  }
  var quran = null, mushaf = null;
  var surah = null, page = null;
  var io = null, hydrateIO = null, keepIO = null, surahPages = [];
  /* Which ayah every word belongs to, and which page each ayah opens on.
     Built once from the page data — see Mushaf.ayahIndex. */
  var ayahs = null;

  // Arabic or English: the page's own two; any other language rides on the English (see i18n.js)
  var lang  = I18n.lang() === 'ar' ? 'ar' : 'en';
  /* The device has the last word every visit: a tap on the theme row holds for
     this tab only, so null here means the device is still in charge. */
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  var themeChoice = null;                       // null | 'light' | 'dark'
  var theme = systemDark.matches ? 'dark' : 'light';
  /* Older versions stored a theme. Clear it, or it would sit there for ever
     being ignored. */
  Store.remove('quran-theme');
  var scale = parseFloat(Store.get('quran-scale')) || 1;
  /* The reader sets the Madinah Mushaf in QCF v4 (the 1441 printing), from
     mushaf-v4.json, or its Tajweed edition (mushaf-tj.json) when the reader
     turns that on. */
  var VERSION = Store.get('quran-tajweed') === 'on' ? 'tj' : 'v4';
  // What the whole edition weighs, said before it is saved for reading offline
  var OFFLINE_MB = { v4: 47, tj: 51 }[VERSION];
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
  var weight = Store.get('quran-weight') || '400';
  var bright = parseInt(Store.get('quran-bright')) || 100;
  var MODES = ['pages', 'spread'];
  /* Shown unless turned off. No width test: CSS takes the arrows away where
     they do not belong, and a window read once at load latches. */
  var turners = Store.get('quran-turners') !== 'off';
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

  var saved = loadSaved();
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

  /* Attribute-safe, for the few places a value from the data is written into
     one. The surah names carry no quotes today; this is so that stays true. */
  function esc(v) {
    return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
                    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  var icon = function (n) { return '<svg class="ic" viewBox="0 0 24 24"><use href="#i-' + n + '"/></svg>'; };
  var ar = function (n) { return String(n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); };
  var num = function (n) { return lang === 'ar' ? ar(n) : String(n); };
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

  /* The name the running head carries: the surah the page opens in. A page
     that opens with a surah's own title needs no name above it, and where
     several start there is no one surah to name. */
  function headOfPage(p) {
    var lines = (mushaf && mushaf.pages[p]) || [];
    var titles = [], first = null;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].t === 'surah') titles.push(lines[i]);
      if (!first && (lines[i].t === 'surah' || lines[i].t === 'ayah')) first = lines[i];
    }
    if (titles.length > 1) return null;
    if (!titles.length) return surahOfPage(p);
    if (first === titles[0]) return null;
    return quran[titles[0].s - 2] || null;   // the surah the title interrupts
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
    flashAyah(key);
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
    applyTheme(themeChoice);
    applyScale(scale);
    applyWeight(weight);
    applyBrightness(bright);
    applyTurners(turners);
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
        buildIndex();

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
          if (ayahAt) flashAyah(found.id + ':' + asked);
          if (asked) history.replaceState(history.state, '', I18n.to('/surah/' + found.id + '/'));
        } else {
          $('.welcome-dots').remove();
          $('.welcome-note').html(
            '<span class="lang-ar">اختر سورة من الفهرس للبدء</span>' +
            '<span class="lang-en">Choose a surah from the index to begin</span>');
          setSidebar(true, true);
        }
        // readqurantoday.com/#ai opens the AI panel, as a link to share; after the surah, which closes panels
        if (location.hash === '#ai') showPanel('ai');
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

  /* Only the turn buttons still need a tooltip. Every setting is a row with
     its name and current value written on it, which is the point: a touch
     screen has no hover to reveal anything with. */
  /* A spread turns sideways, a single page scrolls, so the key differs. Built
     from the same rule the keyboard handler uses, so it says the right one. */
  function turnKey(dir) {
    if (mode === 'spread') return dir > 0 ? '\u2190' : '\u2192';
    return dir > 0 ? '\u2193' : '\u2191';
  }

  /* Built as a node rather than an attribute so the key can be drawn as a key.
     Refilled, not rebuilt: a new node would throw away the fade. */
  function syncTips() {
    $('#page-nav button').each(function () {
      var $b = $(this);
      var text = $b.attr('data-tip-' + lang);
      var key = this.id === 'btn-page-next' ? turnKey(1)
              : this.id === 'btn-page-prev' ? turnKey(-1) : null;
      var $tip = $b.children('.tip');
      if (!$tip.length) {
        $tip = $('<span class="tip" aria-hidden="true"><span></span><kbd></kbd></span>')
          .appendTo($b);
      }
      $tip.children('span').text(text);
      $tip.children('kbd').text(key || '').toggle(!!key);
      /* aria-label, not title: title draws the browser's own tooltip as well,
         so hovering gave two labels one on top of the other. */
      $b.removeAttr('title')
        .attr('aria-label', key ? text + ' (' + key + ')' : text);
    });
    syncFullscreenTip();
    showValues();
  }

  // The corner button says what a click will do, so its label follows the state
  function syncFullscreenTip() {
    var on = !!document.fullscreenElement;
    var text = on ? T('الخروج من ملء الشاشة', 'Exit full screen') : T('ملء الشاشة', 'Full screen');
    // The tile names itself, so no tip repeats it; the key stays in what a screen reader says
    $('#btn-fullscreen').attr('aria-label', text + ' (F)');
  }

  /* The label opens away from the page, turned round where that would put it
     off screen. Checked as the pointer arrives, since all three inputs move. */
  $('#page-nav').on('mouseenter', 'button', function () {
    var $t = $(this).children('.tip');
    if (!$t.length) return;
    $t.removeClass('tip-flip');
    var r = $t[0].getBoundingClientRect();
    if (r.left < 4 || r.right > window.innerWidth - 4) $t.addClass('tip-flip');
  });

  /* What each setting is currently set to, spelled out beside its name. */
  function showValues() {
    var t = {
      mode:    { ar: { pages: 'صفحة واحدة', spread: 'صفحتان' },
                 en: { pages: 'One page', spread: 'Two pages' } },
      weight:  { ar: { '400': 'عادي', '500': 'متوسط', '700': 'عريض' },
                 en: { '400': 'Regular', '500': 'Medium', '700': 'Bold' } },
      onOff:   { ar: { on: 'ظاهرة', off: 'مخفية' },
                 en: { on: 'Shown', off: 'Hidden' } },
      /* The arrows are shown or hidden; offline reading is switched on or off.
         One pair of words cannot honestly do both. */
      onState: { ar: { on: 'مفعّلة', off: 'متوقفة' },
                 en: { on: 'On', off: 'Off' } },
      // Masculine: ملء الشاشة
      fullscreen: { ar: { on: 'مفعّل', off: 'متوقف' },
                    en: { on: 'On', off: 'Off' } },
      theme:   { ar: { light: 'نهاري', dark: 'ليلي' },
                 en: { light: 'Light', dark: 'Dark' } }
    };
    var say = function (k, v) { return T(t[k].ar[v], t[k].en[v]); };
    $('#v-theme').text(say('theme', theme));
    $('#v-mode').text(say('mode', mode));
    $('#v-weight').text(say('weight', weight));
    $('#v-turners').text(say('onOff', turners ? 'on' : 'off'));
    $('#v-tajweed').text(say('onState', VERSION === 'tj' ? 'on' : 'off'));
    $('#v-offline').text(Offline.complete() ? T('محفوظ · ' + ar(OFFLINE_MB) + ' ميغابايت', 'Saved · ' + OFFLINE_MB + ' MB')
      : say('onState', Offline.on() ? 'on' : 'off'));
    $('#v-fullscreen').text(say('fullscreen', document.fullscreenElement ? 'on' : 'off'));
    $('#v-lang').text(I18n.name());
  }

  // --- full screen ---

  // iPhone Safari has no fullscreen API, and the Android shell is full screen already
  $('body').toggleClass('no-fullscreen', !document.fullscreenEnabled || Offline.native());

  $('.fs-toggle').on('click', function () {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(function () {});
  });

  // Esc and the browser's own controls leave full screen too, so follow the event, not the click
  document.addEventListener('fullscreenchange', function () {
    $('body').toggleClass('is-fullscreen', !!document.fullscreenElement);
    syncFullscreenTip();
    showValues();
  });

  /* The page's own words follow I18n; what the script wrote is written again. */
  function applyLang() {
    scheduleFit();  // the turners' names change length with the language
    lang = I18n.lang() === 'ar' ? 'ar' : 'en';
    syncTips();

    /* The download list is built as a string, so its names and its labels are
       in whichever language it was built in. Open, it has to be built again. */
    if (Listen.showing()) Listen.render();
  }

  /** choice is null to follow the device, or the theme the reader picked. */
  function applyTheme(choice) {
    themeChoice = choice;
    theme = choice || (systemDark.matches ? 'dark' : 'light');
    $('body').toggleClass('dark-mode', theme === 'dark')
             .toggleClass('light-mode', theme !== 'dark');

    /* The strip above the page takes the paper's colour, so the screen reads
       as one sheet. The Android shell uses the same pair of values. */
    var paper = theme === 'dark' ? '#1a1f25' : '#fffdf7';
    $('meta[name="theme-color"]').attr('content', paper);

    /* And the phone's own bars, which follow the reader's theme rather than
       the system's — someone reading in dark on a phone set to light was
       given a white strip along the top of a dark page. */
    if (window.QuranShell && QuranShell.theme) {
      try { QuranShell.theme(paper, theme === 'dark'); } catch (e) { /* older shell */ }
    }

    showValues();
  }

  /* QCF page fonts ship a single weight, so a heavier setting is drawn as a
     hairline stroke rather than a font-weight the face does not have. */
  var WEIGHTS = ['400', '500', '700'];

  function applyWeight(w) {
    weight = WEIGHTS.indexOf(String(w)) >= 0 ? String(w) : '400';
    Store.set('quran-weight', weight);
    document.documentElement.style.setProperty('--quran-stroke',
      weight === '700' ? '0.6px' : weight === '500' ? '0.3px' : '0');
    $('#btn-weight-corner').toggleClass('on', weight !== '400').attr('data-w', weight);
    $('#btn-weight').toggleClass('on', weight !== '400')
      .attr('data-tip-ar', 'سماكة الخط — ' + (weight === '700' ? 'عريض' : weight === '500' ? 'متوسط' : 'عادي'))
      .attr('data-tip-en', 'Text weight — ' + (weight === '700' ? 'bold' : weight === '500' ? 'medium' : 'regular'));
    syncTips();
  }

  /* Off by default on one page: the wheel, a drag and the arrow keys already
     move it. A spread is not offered the choice — it turns as a leaf. */
  function applyTurners(on, remember) {
    turners = !!on;
    /* Only a choice is stored. Writing the default here would freeze it, so a
       later change to what the default is would never reach anyone who had
       merely opened the app. */
    if (remember) Store.set('quran-turners', turners ? 'on' : 'off');
    $('body').toggleClass('turners-off', !turners);
    $('#btn-turners').toggleClass('on', turners)
      .attr('data-tip-ar', turners ? 'إخفاء أزرار الشاشة' : 'إظهار أزرار الشاشة')
      .attr('data-tip-en', turners ? 'Hide the on-screen buttons' : 'Show the on-screen buttons');
    syncTips();
  }


  /* Dims the sheets for night reading. A page cannot touch the device
     backlight, so this lightens or darkens what is drawn instead. */
  function applyBrightness(v) {
    bright = Math.min(100, Math.max(55, parseInt(v) || 100));
    Store.set('quran-bright', bright);
    document.documentElement.style.setProperty('--page-brightness', bright / 100);
    $('#brightness').val(bright);
  }

  /* 100% is one whole page on screen; above that the page runs taller and
     scrolls, up to whatever the sheet's width allows. */
  function applyScale(s) {
    // The page at the top of the screen, and how far into it: the same point stays there as the pages grow or shrink
    var area = document.getElementById('content-area'), anchor = null;
    if (mode === 'pages' && area) {
      var top = area.getBoundingClientRect().top;
      [].some.call(document.querySelectorAll('.page-section'), function (el) {
        var r = el.getBoundingClientRect();
        if (r.height > 1 && r.bottom > top + 1) { anchor = { el: el, f: (top - r.top) / r.height }; return true; }
        return false;
      });
    }
    scale = Math.min(2.5, Math.max(0.6, Math.round(s * 100) / 100));
    Store.set('quran-scale', scale);
    document.documentElement.style.setProperty('--quran-scale', scale);
    $('#font-level, #size-corner .sz-level').text(Math.round(scale * 100) + '%');
    refitPages();
    if (anchor) {
      var keep = function () {
        var r = anchor.el.getBoundingClientRect();
        // Instant: the area scrolls smoothly by default, which would show every correction as a glide
        area.scrollTo({ top: area.scrollTop + r.top + anchor.f * r.height - area.getBoundingClientRect().top, behavior: 'instant' });
      };
      keep();
      requestAnimationFrame(keep);
      setTimeout(keep, 250);
    }
  }

  /* The way back to where the reading stopped: opening on the index made
     carrying on the one hard thing, so it is offered at the head of it. */
  /* The reading history: reads.js */
  var reads = Reads.init({
    pages     : PAGES,
    surah     : function () { return surah; },
    quran     : function () { return quran; },
    lang      : function () { return lang; },
    num       : num,
    visit : visit,
    setSidebar: setSidebar,
  });

  /* ---------- surah index ---------- */

  /** A surah as the index writes it, wherever it is listed. */
  function surahRow(s) {
    return '<a class="surah-item" href="' + I18n.to('/surah/' + s.id + '/') + '" data-id="' + s.id + '">' +
      '<span class="surah-num">' + s.id + '</span>' +
      '<span class="surah-names">' +
        '<span class="surah-name-ar" role="img" aria-label="' +
          esc(s.full) + '">' + Mushaf.surahTitle(s.id) + '</span>' +
        '<span class="surah-name-en">' + s.en + '</span>' +
      '</span>' +
      '<span class="surah-ayahs-count">' + s.v + '</span>' +
    '</a>';
  }


  function buildIndex() {
    var groups = {};
    quran.forEach(function (s) { (groups[s.juz] = groups[s.juz] || []).push(s); });

    $('#surah-list').html(Object.keys(groups).sort(function (a, b) { return a - b; }).map(function (j) {
      var items = groups[j].map(surahRow).join('');

      return '<div class="juz-group">' +
        '<div class="juz-label">' +
          '<span class="lang-ar">الجزء ' + j + '</span>' +
          '<span class="lang-en">Juz ' + j + '</span>' +
        '</div>' +
        '<div class="juz-surahs">' + items + '</div>' +
      '</div>';
    }).join(''));
  }

  /* The thirty juz, each opening at its own first page. The row's own title is
     the juz, so it is plain text; the surah it starts in is a quiet meta line,
     which the mushaf's hand is not for. */
  function buildJuz() {
    var starts = mushaf.juzPages;
    $('#juz-list').html(starts.map(function (page, i) {
      var j = i + 1;
      var s = surahOfPage(page);
      return '<a class="surah-item juz-item" href="' + I18n.to('/juz/' + j + '/') + '" data-juz="' + j + '" data-page="' + page + '">' +
        '<span class="surah-num">' + j + '</span>' +
        '<span class="surah-names">' +
          '<span class="juz-head">' +
            '<span class="juz-title">' +
              '<span class="lang-ar">الجزء ' + ar(j) + '</span>' +
              '<span class="lang-en">Juz ' + j + '</span></span>' +
            (s ? '<span class="juz-surah" role="img" aria-label="' + esc(s.full) +
                 '">' + Mushaf.surahTitle(s.id) + '</span>' : '') +
          '</span>' +
          '<span class="juz-where">' +
            '<span class="lang-ar">صفحة ' + ar(page) + '</span>' +
            '<span class="lang-en">Page ' + page + '</span></span>' +
        '</span>' +
      '</a>';
    }).join(''));
  }

  /** Which list the index is showing. */
  function showList(which) {
    $('.list-tab').removeClass('on').filter('[data-list="' + which + '"]').addClass('on');
    $('#surah-list').prop('hidden', which !== 'surahs');
    $('#juz-list').prop('hidden', which !== 'juz');
    if (which === 'juz') buildJuz();
  }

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
    surahPages.forEach(function (p) {
      var section = document.createElement('section');
      section.className = 'page-section' + (isSaved(p) ? ' saved' : '');
      section.setAttribute('data-page', p);

      /* Bookmark ribbon: hung off the top edge, above everything the sheet
         prints, so it can never crowd the type. */
      var ribbon = document.createElement('button');
      ribbon.className = 'page-ribbon';
      ribbon.setAttribute('data-page', p);
      ribbon.title = T('حفظ الصفحة', 'Bookmark this page');
      section.appendChild(ribbon);

      /* The running head a printed mushaf carries: juz on the reading side,
         the surah in the middle, the folio on the other side. */
      var ps = headOfPage(p);
      var j = juzOfPage(p);
      var head = document.createElement('div');
      head.className = 'page-head';
      head.innerHTML =
        '<span class="page-label ph-juz">' +
          T('الجزء {n}', 'Juz {n}', { n: num(j) }) + '</span>' +
        /* The name in the mushaf's own ornamental face. Named for a screen
           reader, since the glyphs are private-use and read as nothing. A page
           that opens on its surah's own title has no name in the head. */
        (ps
          ? '<span class="page-label ph-surah" role="img" aria-label="' +
              esc(ps.full) + '">' + Mushaf.surahTitle(ps.id) + '</span>'
          : '<span class="page-label ph-surah"></span>') +
        '<span class="page-label ph-page">' +
          T('الصفحة {n}', 'Page {n}', { n: num(p) }) + '</span>';
      section.appendChild(head);

      /* Only the line count varies by page; how wide a line is drawn is the
         same throughout, so it is set once on the container the type size is
         worked out on. */
      section.style.setProperty('--m-lines', mushaf.pages[p].length);

      /* The shell only; the lines are built when the page comes into reach.
         Building all 6400 words of Al-Baqarah up front is what made it crawl. */
      section.appendChild(Mushaf.createBox());

      var foot = document.createElement('div');
      foot.className = 'page-footer';
      foot.innerHTML = '<span class="page-label">' + num(p) + '</span>';
      section.appendChild(foot);

      container.appendChild(section);
    });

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
      watchFonts();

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
    publishSheetWidth();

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

  /* Only the pages near the reader are built. Two margins rather than one, so
     scrolling back and forth does not thrash: built early, dropped late. */
  var BUILD_MARGIN = '150% 0px';
  var KEEP_MARGIN  = '400% 0px';

  /* The same two margins, turned on their side: a phone lays the pages across
     rather than down, so top-bottom would build nothing ahead of the swipe. */
  var BUILD_MARGIN_X = '0px 150%';
  var KEEP_MARGIN_X  = '0px 400%';



  function watchFonts() {
    if (hydrateIO) hydrateIO.disconnect();
    if (keepIO) keepIO.disconnect();

    /* On a phone the pager owns this. It has to: only three pages are in the
       layout at a time, so what a page is doing in the viewport says nothing
       about whether the reader is about to want it. */
    if (Pager.paging()) return;

    var root = document.getElementById('content-area');
    var sections = document.querySelectorAll('#ayahs-container .page-section');

    if (!window.IntersectionObserver) {
      sections.forEach(function (el) { Leaves.hydrate(el); });
      return;
    }

    var across = Pager.paging();

    hydrateIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) Leaves.hydrate(e.target); });
    }, { root: root, rootMargin: across ? BUILD_MARGIN_X : BUILD_MARGIN });

    keepIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (!e.isIntersecting) Leaves.dehydrate(e.target); });
    }, { root: root, rootMargin: across ? KEEP_MARGIN_X : KEEP_MARGIN });

    sections.forEach(function (el) { hydrateIO.observe(el); keepIO.observe(el); });
  }


  /** Re-measure the pages that are currently built — after a resize or zoom. */
  /* The turners flank the page, so CSS needs the sheet's width: --m-size
     resolves against a container query only inside #ayahs-container. */
  function publishSheetWidth() {
    /* Asked first and outside everything below: a run that bailed early used
       to take the recheck with it, and the bailed verdict stood. */
    scheduleFit();

    var want = mode === 'spread' ? 2 : 1, w = 0, n = 0;
    document.querySelectorAll('.page-section').forEach(function (s) {
      if (n >= want) return;
      // The laid-out width, which the magnifier's scale leaves alone: the turners stay put
      var width = s.offsetWidth;
      if (width > 1) { w += width; n++; }
    });
    if (w < 1) return;

    /* Written every time. Remembering the last value and skipping the write
       lets the two disagree, and then it is never corrected. */
    document.documentElement.style.setProperty('--sheet-w', Math.round(w) + 'px');
  }

  /* Once the page has stopped moving: a turner measured against a half-placed
     spread latches a wrong answer. Once next frame, once a moment later. */
  var fitFrame = null, fitLater = null;

  function scheduleFit() {
    if (fitFrame === null) {
      fitFrame = requestAnimationFrame(function () { fitFrame = null; fitTurners(); });
    }
    clearTimeout(fitLater);
    fitLater = setTimeout(fitTurners, 250);
  }

  /**
   * Take the turners away when they would sit on the page.
   *
   * Asked of the pixels, not the layout: do the button and the sheet share any
   * horizontal space? Hidden with visibility, not display — one taken out of
   * the flow has no box, so the two would swap places for ever.
   */
  var turnAt = null;
  function fitTurners() {
    var nav = document.getElementById('page-nav');
    if (!nav) return;
    // Magnified pages cover the screen by design; the verdict from the page as laid out stands
    if (document.body.classList.contains('magnified')) return;

    /* Every sheet on screen, not the first one found. A spread has two, and
       the turner that would sit on the second is the left one — exactly the
       case a single measurement misses. */
    var sheets = [];
    document.querySelectorAll('.page-section').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.width > 1 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth) sheets.push(r);
    });

    /* Nothing measurable: an absence of evidence, not evidence of an overlap.
       Returning here left one transient overlap hiding the turners for good. */
    if (!sheets.length) {
      document.body.classList.remove('turners-noroom');
      return;
    }

    // Beside the sheets, never on them: one gap from each outer edge, the mushaf's next page on the left
    var GAP = 24, EDGE = 8;
    var left = Math.min.apply(null, sheets.map(function (s) { return s.left; }));
    var right = Math.max.apply(null, sheets.map(function (s) { return s.right; }));
    // Held where they were for this window and mode, so a narrower page does not move them under the pointer
    var key = window.innerWidth + 'x' + window.innerHeight + mode + getComputedStyle(document.documentElement).getPropertyValue('--quran-scale');
    if (turnAt && turnAt.key === key) { left = Math.min(left, turnAt.left); right = Math.max(right, turnAt.right); }
    turnAt = { key: key, left: left, right: right };
    var next = document.getElementById('btn-page-next'), prev = document.getElementById('btn-page-prev');
    var limit = window.innerWidth - EDGE;
    var tab = document.getElementById('sidebar-handle');
    // The menu's tab in the middle unless the turner beside the page needs it; then at the top right
    document.body.classList.remove('tab-top');
    var tr = tab && tab.getBoundingClientRect();
    var place = function () {
      // Both turners as wide as the wider one, whatever their names
      next.style.width = prev.style.width = '';
      var same = Math.max(next.offsetWidth, prev.offsetWidth);
      next.style.width = prev.style.width = same + 'px';
      var nw = same, pw = same;
      var nx = left - GAP - nw, px = right + GAP;
      next.style.left = nx + 'px';
      prev.style.left = px + 'px';
      if (nx < EDGE || px + pw > limit) return false;
      // The Surah list tile, should the two meet at one height
      var pr = prev.getBoundingClientRect();
      return !(tr && tr.width && tr.top < pr.bottom && tr.bottom > pr.top && px + pw > tr.left - EDGE);
    };
    // Named first; a name too long for the room goes, then the arrow if even that has none
    document.body.classList.remove('turners-short', 'turners-noroom');
    // In the middle, unless the left column of tiles reaches it: then both just below the column
    nav.style.top = '';
    place();
    var nr = next.getBoundingClientRect(), low = 0;
    ['btn-fullscreen', 'btn-legend', 'btn-theme-corner', 'btn-lang-corner', 'btn-weight-corner', 'btn-mode-corner', 'btn-saved-corner', 'btn-video-corner'].forEach(function (id) {
      var r = document.getElementById(id).getBoundingClientRect();
      if (r.width && r.right > nr.left && r.left < nr.right && r.bottom > nr.top && r.top < nr.bottom) low = Math.max(low, r.bottom);
    });
    if (low) nav.style.top = (low + 10 + nr.height / 2) + 'px';
    if (!place() && tr && tr.width) {
      document.body.classList.add('tab-top');
      tr = tab.getBoundingClientRect();
    }
    if (!place()) document.body.classList.add('turners-short');
    document.body.classList.toggle('turners-noroom', !place());
    document.body.classList.add('turners-placed');
  }

  /* Keep --sheet-w true by watching the sheet rather than by being told: the
     three places that used to republish it each had a gap. */
  function watchSheetWidth() {
    if (!window.ResizeObserver) return;
    var area = document.getElementById('content-area');
    if (!area) return;
    new ResizeObserver(function () { publishSheetWidth(); }).observe(area);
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
    publishSheetWidth();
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

  /* ---------- saved pages ---------- */

  function loadSaved() {
    try {
      return (JSON.parse(Store.get('quran-saved') || '[]') || [])
        .filter(function (b) { return b && typeof b.page === 'number'; });
    } catch (e) { return []; }
  }

  function isSaved(p) {
    return saved.some(function (b) { return b.page === parseInt(p); });
  }

  function toggleSaved(p) {
    p = parseInt(p);
    if (!p) return;
    var i = saved.findIndex(function (b) { return b.page === p; });
    if (i >= 0) saved.splice(i, 1);
    else saved.push({
      page: p, surahId: surah.id, surahName: surah.name,
      surahEn: surah.en, date: Date.now()
    });
    Store.set('quran-saved', JSON.stringify(saved));
    $('.page-section[data-page="' + p + '"]').toggleClass('saved', i < 0);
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
    setTimeout(syncTips, 0);

    if (magnify) magnify.reset();
    $('body').attr('data-mode', mode).toggleClass('no-spread', noSpread);
    var name = { ar: { pages: 'صفحة واحدة', spread: 'صفحتان' },
                 en: { pages: 'One page', spread: 'Two pages' } };
    $('#btn-mode').attr('data-tip-ar', 'طريقة العرض — ' + name.ar[mode])
                  .attr('data-tip-en', 'Reading mode — ' + name.en[mode]);
    syncTips();
    /* quiet is the restore on boot; only a deliberate switch is worth an event. */
    if (!quiet) track('reading-mode', { mode: mode });
    /* The page list itself differs by mode — a spread needs its facing page,
       which may belong to the surah next door. */
    if (!quiet && surah) open(surah, pageToReopen());
  }


  function renderSaved() {
    if (!saved.length) {
      $('#bookmarks-list').html(
        '<div class="empty-state">' + icon('bookmark') +
        '<p class="lang-ar">لا توجد صفحات محفوظة</p>' +
        '<p class="lang-en">No saved pages yet</p></div>'
      );
      return;
    }
    $('#bookmarks-list').html(
      saved.slice().sort(function (a, b) { return a.page - b.page; }).map(function (b) {
        return '<div class="bookmark-card" data-page="' + b.page + '">' +
          '<span class="bpn">' +
            '<span class="bpn-value">' + num(b.page) + '</span>' +
            '<span class="bpn-label lang-ar">صفحة</span>' +
            '<span class="bpn-label lang-en">page</span>' +
          '</span>' +
          '<span class="bookmark-info">' +
            '<span class="bookmark-surah">' + title({ name: b.surahName, en: b.surahEn }) + '</span>' +
            '<span class="bookmark-detail">' + new Date(b.date).toLocaleDateString() + '</span>' +
          '</span>' +
          '<button class="bookmark-delete" data-page="' + b.page + '">' + icon('trash') + '</button>' +
        '</div>';
      }).join('')
    );
  }

  function showPanel(which) {
    if (which === 'saved') renderSaved();
    $('#bookmarks-panel').prop('hidden', which !== 'saved');
    $('#help-panel').prop('hidden', which !== 'help');
    $('#feedback-panel').prop('hidden', which !== 'feedback');
    $('#ai-panel').prop('hidden', which !== 'ai');
    $('#btn-bookmarks').toggleClass('on', which === 'saved');
    $('#btn-help').toggleClass('on', which === 'help');
    $('#btn-feedback').toggleClass('on', which === 'feedback');
    if (which === 'feedback') sayFeedback();
    $('#overlay').prop('hidden', !(which || sideOpen));
  }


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
  $('#btn-bookmarks').on('click', function () {
    showPanel($('#bookmarks-panel').prop('hidden') ? 'saved' : null);
  });
  $('#btn-help').on('click', function () {
    showPanel($('#help-panel').prop('hidden') ? 'help' : null);
  });
  $('#btn-feedback').on('click', function () {
    showPanel($('#feedback-panel').prop('hidden') ? 'feedback' : null);
  });
  $('#btn-ai').on('click', function () {
    showPanel($('#ai-panel').prop('hidden') ? 'ai' : null);
    track('ai-panel');
  });
  $('#btn-close-bookmarks, #btn-close-help, #btn-close-feedback, #btn-close-ai').on('click', function () { showPanel(null); });

  /* The server's address, copied; where the clipboard is refused, selected for the reader to copy */
  $('#btn-ai-copy').on('click', function () {
    var box = $('#ai-url')[0], btn = this;
    function done() {
      $(btn).find('.lang-ar').text('تم النسخ');
      $(btn).find('.lang-en').text(T('تم النسخ', 'Copied'));
      track('ai-copy');
    }
    box.select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(box.value).then(done, function () { /* left selected */ });
    } else if (document.execCommand && document.execCommand('copy')) done();
  });

  /* The feedback form: report.js */
  var sayFeedback = Report.init({
    lang       : function () { return lang; },
    theme      : function () { return theme; },
    themeChoice: function () { return themeChoice; },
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

  $('.list-switch').on('click', '.list-tab', function () {
    showList($(this).data('list'));
  });

  /* The same three things opening a surah does: go there, say so in the url,
     and give the page the room back. */
  $('#juz-list').on('click', '.juz-item', function (e) {
    e.preventDefault();
    var page = +$(this).data('page');
    visit(surahOfJuz(page), page, '/juz/' + $(this).data('juz') + '/');
    setSidebar(false);
  });

  /* Searching is asking for a surah, so the search box brings that list back. */
  $('#surah-search').on('input', function () { showList('surahs'); });

  $('#btn-to-index').on('click', function () { setSidebar(true); });

  document.addEventListener('recite:opened', function () {
    if (phoneLayout.matches) showChrome(true);
  });





  $('#btn-mode').on('click', function () {
    applyMode(MODES[(MODES.indexOf(wantMode) + 1) % MODES.length]);
  });

  $('#btn-turners').on('click', function () { applyTurners(!turners, true); });

  /* Some 40 MB both ways: asked before it is written to the device, and before it is
     thrown away. The app has every page in its package, so it asks nothing. */
  $('#btn-offline').on('click', function () {
    var on = Offline.on();
    if (!Offline.native() && !window.confirm(on
      ? T('حذف النسخة المحفوظة للقراءة دون اتصال (' + ar(OFFLINE_MB) + ' ميغابايت)؟', 'Remove the offline copy (' + OFFLINE_MB + ' MB)?')
      : T('حفظ المصحف كاملًا للقراءة دون اتصال؟ نحو ' + ar(OFFLINE_MB) + ' ميغابايت.', 'Save the whole mushaf for offline reading? About ' + OFFLINE_MB + ' MB.'))) return;
    Offline.apply(!on, true);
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
      OFFLINE_MB = { v4: 47, tj: 51 }[VERSION];
      if (VERSION === 'tj') darkPalette();
      mushaf = data;
      ayahs = Mushaf.ayahIndex(mushaf.pages, mushaf.marks || {}, VERSION);
      Mushaf.loadPageFont(VERSION, mushaf.basmalah.page, true);
      showEdition();
      Offline.refill();
      showValues();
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
  $('#btn-theme-corner, #btn-bar-theme').on('click', function () { $('#btn-theme').trigger('click'); });
  $('#btn-weight-corner').on('click', function () { $('#btn-weight').trigger('click'); });
  $('#btn-saved-corner').on('click', function () { $('#btn-bookmarks').trigger('click'); });

  /* The index's width, dragged at its inner edge and kept */
  (function () {
    var grip = document.getElementById('sidebar-resize');
    var root = document.documentElement;
    var fit = function (px) { return Math.round(Math.min(Math.max(px, 260), Math.min(640, window.innerWidth * 0.6))); };
    var kept = +Store.get('quran-sidebar-w');
    if (kept) root.style.setProperty('--sidebar-w', fit(kept) + 'px');
    if (!grip) return;
    grip.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      document.body.classList.add('sidebar-sizing');
    });
    grip.addEventListener('pointermove', function (e) {
      if (!grip.hasPointerCapture(e.pointerId)) return;
      root.style.setProperty('--sidebar-w', fit(window.innerWidth - e.clientX) + 'px');
    });
    var done = function (e) {
      if (!grip.hasPointerCapture(e.pointerId)) return;
      grip.releasePointerCapture(e.pointerId);
      document.body.classList.remove('sidebar-sizing');
      Store.set('quran-sidebar-w', parseInt(getComputedStyle(root).getPropertyValue('--sidebar-w')));
    };
    grip.addEventListener('pointerup', done);
    grip.addEventListener('pointercancel', done);
  })();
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

  $('#btn-weight').on('click', function () {
    applyWeight(WEIGHTS[(WEIGHTS.indexOf(weight) + 1) % WEIGHTS.length]);
  });
  $('#brightness').on('input', function () { applyBrightness($(this).val()); });

  $('#btn-clear-data').on('click', function () {
    var msg = T('سيُحذف كل ما هو محفوظ: الصفحات المحفوظة، آخر موضع قراءة، والإعدادات. متابعة؟',
      'This clears everything stored: saved pages, last position and settings. Continue?');
    if (!window.confirm(msg)) return;
    Store.clear();
    location.reload();
  });
  /* Straight between the two. The tap holds until the tab is closed; the next
     visit starts from the device again. */
  $('#btn-theme').on('click', function () {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  });

  /* The device switching mid-visit is followed, unless this visit has already
     been overridden by hand. */
  systemDark.addEventListener('change', function () {
    if (themeChoice === null) applyTheme(null);
  });
  $('#btn-font-inc, #size-corner .sz-inc').on('click', function () { applyScale(scale + 0.1); });
  $('#btn-font-dec, #size-corner .sz-dec').on('click', function () { applyScale(scale - 0.1); });

  /* The languages, a menu of their own, from Settings, the corner or the phone's bar: each by its
     own name, and under it the name the site's language gives it */
  function showLangMenu(open) {
    var $list = $('#lang-list');
    if (open) {
      var names = null;
      try { names = new Intl.DisplayNames([I18n.lang()], { type: 'language' }); } catch (e) { /* the own names alone */ }
      $list.empty();
      I18n.LANGS.forEach(function (l) {
        var said = names ? names.of(l.code) : '';
        var $b = $('<button type="button" role="option" class="lang-opt"></button>')
          .attr({ 'data-code': l.code, 'aria-selected': String(l.code === I18n.lang()) });
        $('<span class="lo-own"></span>').attr({ lang: l.code, dir: l.dir }).text(l.name).appendTo($b);
        if (said && said.toLowerCase() !== l.name.toLowerCase()) $('<span class="lo-said"></span>').text(said).appendTo($b);
        $b.appendTo($list);
      });
    }
    $('#lang-menu').prop('hidden', !open);
    $('#btn-lang, #btn-lang-corner, #btn-bar-lang').attr('aria-expanded', String(open));
    if (open) {
      var on = $list[0].querySelector('[aria-selected="true"]');
      if (on) on.focus({ preventScroll: true });
    }
  }
  $('#btn-lang, #btn-lang-corner, #btn-bar-lang').on('click', function () { showLangMenu($('#lang-menu').prop('hidden')); });
  $('#btn-close-lang').on('click', function () { showLangMenu(false); });
  $(document).on('keydown', function (e) { if (e.key === 'Escape' && !$('#lang-menu').prop('hidden')) showLangMenu(false); });
  // A click anywhere else puts it away, as a menu does; the buttons that open it toggle it themselves
  document.addEventListener('click', function (e) {
    if ($('#lang-menu').prop('hidden')) return;
    if (e.target.closest('#lang-menu, #btn-lang, #btn-lang-corner, #btn-bar-lang')) return;
    showLangMenu(false);
  }, true);
  $(document).on('click', '#lang-list .lang-opt', function () {
    var code = $(this).attr('data-code');
    showLangMenu(false);
    if (code === I18n.lang()) return;
    I18n.set(code);
    // The translation follows a language chosen here; kept for the meaning window, which loads when opened
    if (code !== 'ar') {
      Store.set('quran-translation-follow', code);
      Store.set('quran-translation-lang', code);
      document.dispatchEvent(new CustomEvent('ui:chosen', { detail: code }));
      document.dispatchEvent(new CustomEvent('meaning:lang', { detail: code }));
    }
    applyLang();
    if (window.Recite) Recite.relabel();
    if (surah) open(surah, page);
  });
  /* A language's words arrive after the page is built: what the script wrote is relabelled in place. */
  document.addEventListener('ui:lang', function () {
    applyLang();
    if (window.Recite) Recite.relabel();
    $('.page-section[data-page]').each(function () {
      var p = +this.getAttribute('data-page');
      $(this).find('.ph-juz').text(T('الجزء {n}', 'Juz {n}', { n: num(juzOfPage(p)) }));
      $(this).find('.ph-page').text(T('الصفحة {n}', 'Page {n}', { n: num(p) }));
      $(this).find('.page-ribbon').attr('title', T('حفظ الصفحة', 'Bookmark this page'));
    });
  });


  $('#overlay').on('click', function () {
    showPanel(null);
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

  $(document).on('click', '.page-ribbon', function () { toggleSaved($(this).data('page')); });

  $(document).on('click', '.bookmark-card', function () {
    var p = +$(this).data('page');
    var b = saved.find(function (x) { return x.page === p; });
    var s = b && surahById(b.surahId);
    if (!s) return;
    showPanel(null);
    visit(s, b.page);
  });

  $(document).on('click', '.bookmark-delete', function (e) {
    e.stopPropagation();
    toggleSaved($(this).data('page'));
    renderSaved();
  });

  $('#btn-clear-bookmarks').on('click', function () {
    saved = [];
    Store.set('quran-saved', '[]');
    $('.page-section').removeClass('saved');
    renderSaved();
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
    esc       : esc,
    ar        : ar,
    surahRow  : surahRow,
    goToAyah  : goToAyah,
    setSidebar: setSidebar,
  });

  /* The ayah asked for, marked on the page it was found on, briefly, as the app
     flashes it rather than leaving it marked.

     Drawn as one band a line, behind the words, rather than as a wash on each:
     the mushaf justifies a line by spacing its words, so the gaps are not text
     and cannot be painted — per-word washes leave the spaces empty and double
     in colour wherever two of them meet.

     Waits for a sheet that is ready, not merely built: a page's lines are held
     invisible until its font has arrived and the fit has run, and a flash spent
     behind that is one the reader never sees. */
  function flashAyah(key) {
    if (!key) return;
    var until = performance.now() + 15000;

    (function look() {
      var words = [].slice.call(document.querySelectorAll('.m-word[data-a="' + key + '"]'))
        .filter(function (w) {
          var box = w.closest('.mushaf');
          return box && box.classList.contains('ready');
        });

      if (!words.length) {
        if (performance.now() < until) requestAnimationFrame(look);
        return;
      }

      /* Brought into view only if it is not already: `nearest` moves the least
         it can, where `center` hauled a page that was perfectly readable.
         Never in the phone's pager, whose position is its own. */
      if (!Pager.paging()) words[0].scrollIntoView({ block: 'nearest' });

      bandAyah(words);
    }());
  }

  /** One band a line, spanning the words of the ayah that sit on it. */
  function bandAyah(words) {
    var lines = [];

    words.forEach(function (w) {
      var box = w.closest('.mushaf');
      var r = w.getBoundingClientRect();
      /* A line is a row of words sharing a top, within one sheet. */
      var line = lines.filter(function (l) {
        return l.box === box && Math.abs(l.top - r.top) < 4;
      })[0];
      if (!line) { lines.push({ box: box, top: r.top, bottom: r.bottom, left: r.left, right: r.right }); return; }
      line.left = Math.min(line.left, r.left);
      line.right = Math.max(line.right, r.right);
      line.top = Math.min(line.top, r.top);
      line.bottom = Math.max(line.bottom, r.bottom);
    });

    lines.forEach(function (l) {
      var at = l.box.getBoundingClientRect();
      var band = document.createElement('div');
      band.className = 'r-flash-band';
      band.style.left = (l.left - at.left) + 'px';
      band.style.top = (l.top - at.top) + 'px';
      band.style.width = (l.right - l.left) + 'px';
      band.style.height = (l.bottom - l.top) + 'px';
      l.box.appendChild(band);
      setTimeout(function () { band.remove(); }, 3200);
    });
  }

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
    else if (e.key === 'Escape') { showPanel(null); magnify.reset(); }
    // The text size shows only on one page; in a spread it would change unseen and surprise later
    else if ((e.key === '+' || e.key === '=') && mode !== 'spread') applyScale(scale + 0.1);
    else if (e.key === '-' && mode !== 'spread') applyScale(scale - 0.1);
    else if (e.key === '0') { applyScale(1); magnify.reset(); }   // back to a whole page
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
    ar   : ar,
    num  : num,
    esc  : esc,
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
    ar        : ar,
    surah     : function () { return surah; },
    pagesOf   : pagesOf,
    showValues: showValues,
    syncTips  : syncTips,
  });

  Leaves.init({
    version : function () { return VERSION; },
    data    : function () { return mushaf; },
    ayahs   : function () { return ayahs; },
    mode    : function () { return mode; },
    page    : function () { return page; },
    fitted  : publishSheetWidth,
    settled : settled,
    setPage : setPage,
  });

  watchSheetWidth();
  Pager.start();
  init();
});
