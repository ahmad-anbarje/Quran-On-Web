/**
 * Saved pages: the ribbon in a page's corner, and the list of those marked.
 *
 * The reader (app.js) lends the surah open and the way to a page through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  var saved = load();

  var icon = function (n) { return '<svg class="ic" viewBox="0 0 24 24"><use href="#i-' + n + '"/></svg>'; };

  function load() {
    try {
      return (JSON.parse(Store.get('quran-saved') || '[]') || [])
        .filter(function (b) { return b && typeof b.page === 'number'; });
    } catch (e) { return []; }
  }

  function has(p) {
    return saved.some(function (b) { return b.page === parseInt(p); });
  }

  function toggle(p) {
    p = parseInt(p);
    if (!p) return;
    var surah = app.surah();
    var i = saved.findIndex(function (b) { return b.page === p; });
    if (i >= 0) saved.splice(i, 1);
    else saved.push({
      page: p, surahId: surah.id, surahName: surah.name,
      surahEn: surah.en, date: Date.now()
    });
    Store.set('quran-saved', JSON.stringify(saved));
    $('.page-section[data-page="' + p + '"]').toggleClass('saved', i < 0);
  }

  function render() {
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
            '<span class="bpn-value">' + Fmt.num(b.page) + '</span>' +
            '<span class="bpn-label lang-ar">صفحة</span>' +
            '<span class="bpn-label lang-en">page</span>' +
          '</span>' +
          '<span class="bookmark-info">' +
            '<span class="bookmark-surah">' + app.title({ name: b.surahName, en: b.surahEn }) + '</span>' +
            '<span class="bookmark-detail">' + new Date(b.date).toLocaleDateString() + '</span>' +
          '</span>' +
          '<button class="bookmark-delete" data-page="' + b.page + '">' + icon('trash') + '</button>' +
        '</div>';
      }).join('')
    );
  }

  /** surah(), surahById(), title(), visit(), closePanels() */
  function init(host) {
    app = host;

    $(document).on('click', '.page-ribbon', function () { toggle($(this).data('page')); });

    $(document).on('click', '.bookmark-card', function () {
      var p = +$(this).data('page');
      var b = saved.find(function (x) { return x.page === p; });
      var s = b && app.surahById(b.surahId);
      if (!s) return;
      app.closePanels();
      app.visit(s, b.page);
    });

    $(document).on('click', '.bookmark-delete', function (e) {
      e.stopPropagation();
      toggle($(this).data('page'));
      render();
    });

    $('#btn-clear-bookmarks').on('click', function () {
      saved = [];
      Store.set('quran-saved', '[]');
      $('.page-section').removeClass('saved');
      render();
    });
  }

  global.Saved = {
    init: init,
    has: has,
    render: render,
  };
}(window));
