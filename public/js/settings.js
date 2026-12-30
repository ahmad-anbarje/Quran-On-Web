/**
 * The settings that change how the page looks: theme, weight, brightness, text
 * size, the on-screen buttons, full screen and offline reading; what each is set
 * to, written beside its name.
 *
 * The reader (app.js) lends the reading mode, the edition and the refit of the
 * pages through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  /* The device has the last word every visit: a tap on the theme row holds for
     this tab only, so null here means the device is still in charge. */
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  var themeChoice = null;                       // null | 'light' | 'dark'
  var theme = systemDark.matches ? 'dark' : 'light';
  /* Older versions stored a theme. Clear it, or it would sit there for ever
     being ignored. */
  Store.remove('quran-theme');
  var scale = parseFloat(Store.get('quran-scale')) || 1;
  var weight = Store.get('quran-weight') || '400';
  var bright = parseInt(Store.get('quran-bright')) || 100;
  /* Shown unless turned off. No width test: CSS takes the arrows away where
     they do not belong, and a window read once at load latches. */
  var turners = Store.get('quran-turners') !== 'off';
  // What each whole edition weighs, said before it is saved for reading offline
  var OFFLINE_MB = { v4: 47, tj: 51 };

  // --- what they say ---

  /** Everything here that names a state, said again. */
  function say() {
    Turners.tips();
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
    var word = function (k, v) { return T(t[k].ar[v], t[k].en[v]); };
    $('#v-theme').text(word('theme', theme));
    $('#v-mode').text(word('mode', app.mode()));
    $('#v-weight').text(word('weight', weight));
    $('#v-turners').text(word('onOff', turners ? 'on' : 'off'));
    $('#v-tajweed').text(word('onState', app.version() === 'tj' ? 'on' : 'off'));
    var mb = OFFLINE_MB[app.version()];
    $('#v-offline').text(Offline.complete() ? T('محفوظ · ' + Fmt.ar(mb) + ' ميغابايت', 'Saved · ' + mb + ' MB')
      : word('onState', Offline.on() ? 'on' : 'off'));
    $('#v-fullscreen').text(word('fullscreen', document.fullscreenElement ? 'on' : 'off'));
    $('#v-lang').text(I18n.name());
  }

  // --- what they do ---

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
    say();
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
    say();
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
    if (app.mode() === 'pages' && area) {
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
    app.refit();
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

  function bigger() { applyScale(scale + 0.1); }
  function smaller() { applyScale(scale - 0.1); }
  function wholePage() { applyScale(1); }

  /** As they were left, put on the page. */
  function start() {
    applyTheme(themeChoice);
    applyScale(scale);
    applyWeight(weight);
    applyBrightness(bright);
    applyTurners(turners);
  }

  /** mode(), version(), refit() */
  function init(host) {
    app = host;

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

    $('#btn-turners').on('click', function () { applyTurners(!turners, true); });

    /* Some 40 MB both ways: asked before it is written to the device, and before it is
       thrown away. The app has every page in its package, so it asks nothing. */
    $('#btn-offline').on('click', function () {
      var on = Offline.on(), mb = OFFLINE_MB[app.version()];
      if (!Offline.native() && !window.confirm(on
        ? T('حذف النسخة المحفوظة للقراءة دون اتصال (' + Fmt.ar(mb) + ' ميغابايت)؟', 'Remove the offline copy (' + mb + ' MB)?')
        : T('حفظ المصحف كاملًا للقراءة دون اتصال؟ نحو ' + Fmt.ar(mb) + ' ميغابايت.', 'Save the whole mushaf for offline reading? About ' + mb + ' MB.'))) return;
      Offline.apply(!on, true);
    });

    $('#btn-theme-corner, #btn-bar-theme').on('click', function () { $('#btn-theme').trigger('click'); });
    $('#btn-weight-corner').on('click', function () { $('#btn-weight').trigger('click'); });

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
    $('#btn-font-inc, #size-corner .sz-inc').on('click', bigger);
    $('#btn-font-dec, #size-corner .sz-dec').on('click', smaller);
  }

  global.Settings = {
    init: init,
    start: start,
    say: say,
    showValues: showValues,
    bigger: bigger,
    smaller: smaller,
    wholePage: wholePage,
    theme: function () { return theme; },
    themeChoice: function () { return themeChoice; },
  };
}(window));
