/**
 * The index: the surahs grouped by juz, the thirty juz, and how wide it stands.
 *
 * The reader (app.js) lends the surahs and where each juz opens through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  /** A surah as the index writes it, wherever it is listed. */
  function row(s) {
    return '<a class="surah-item" href="' + I18n.to('/surah/' + s.id + '/') + '" data-id="' + s.id + '">' +
      '<span class="surah-num">' + s.id + '</span>' +
      '<span class="surah-names">' +
        '<span class="surah-name-ar" role="img" aria-label="' +
          Fmt.esc(s.full) + '">' + Mushaf.surahTitle(s.id) + '</span>' +
        '<span class="surah-name-en">' + s.en + '</span>' +
      '</span>' +
      '<span class="surah-ayahs-count">' + s.v + '</span>' +
    '</a>';
  }

  function build() {
    var groups = {};
    app.quran().forEach(function (s) { (groups[s.juz] = groups[s.juz] || []).push(s); });

    $('#surah-list').html(Object.keys(groups).sort(function (a, b) { return a - b; }).map(function (j) {
      var items = groups[j].map(row).join('');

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
    var starts = app.juzPages();
    $('#juz-list').html(starts.map(function (page, i) {
      var j = i + 1;
      var s = app.surahOfPage(page);
      return '<a class="surah-item juz-item" href="' + I18n.to('/juz/' + j + '/') + '" data-juz="' + j + '" data-page="' + page + '">' +
        '<span class="surah-num">' + j + '</span>' +
        '<span class="surah-names">' +
          '<span class="juz-head">' +
            '<span class="juz-title">' +
              '<span class="lang-ar">الجزء ' + Fmt.ar(j) + '</span>' +
              '<span class="lang-en">Juz ' + j + '</span></span>' +
            (s ? '<span class="juz-surah" role="img" aria-label="' + Fmt.esc(s.full) +
                 '">' + Mushaf.surahTitle(s.id) + '</span>' : '') +
          '</span>' +
          '<span class="juz-where">' +
            '<span class="lang-ar">صفحة ' + Fmt.ar(page) + '</span>' +
            '<span class="lang-en">Page ' + page + '</span></span>' +
        '</span>' +
      '</a>';
    }).join(''));
  }

  /** Which list the index is showing. */
  function show(which) {
    $('.list-tab').removeClass('on').filter('[data-list="' + which + '"]').addClass('on');
    $('#surah-list').prop('hidden', which !== 'surahs');
    $('#juz-list').prop('hidden', which !== 'juz');
    if (which === 'juz') buildJuz();
  }

  function resizable() {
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
  }

  /** quran(), juzPages(), surahOfPage() */
  function init(host) {
    app = host;
    resizable();

    $('.list-switch').on('click', '.list-tab', function () {
      show($(this).data('list'));
    });

    /* Searching is asking for a surah, so the search box brings that list back. */
    $('#surah-search').on('input', function () { show('surahs'); });
  }

  global.SurahList = {
    init: init,
    row: row,
    build: build,
  };
}(window));
