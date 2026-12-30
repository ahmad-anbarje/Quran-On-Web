/**
 * The menu of languages.
 *
 * The reader (app.js) lends what is to be done once one is chosen.
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  /* The languages, a menu of their own, from Settings, the corner or the phone's bar: each by its
     own name, and under it the name the site's language gives it */
  function show(open) {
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

  /** changed() */
  function init(host) {
    app = host;

    $('#btn-lang, #btn-lang-corner, #btn-bar-lang').on('click', function () { show($('#lang-menu').prop('hidden')); });
    $('#btn-close-lang').on('click', function () { show(false); });
    $(document).on('keydown', function (e) { if (e.key === 'Escape' && !$('#lang-menu').prop('hidden')) show(false); });
    // A click anywhere else puts it away, as a menu does; the buttons that open it toggle it themselves
    document.addEventListener('click', function (e) {
      if ($('#lang-menu').prop('hidden')) return;
      if (e.target.closest('#lang-menu, #btn-lang, #btn-lang-corner, #btn-bar-lang')) return;
      show(false);
    }, true);
    $(document).on('click', '#lang-list .lang-opt', function () {
      var code = $(this).attr('data-code');
      show(false);
      if (code === I18n.lang()) return;
      I18n.set(code);
      // The translation follows a language chosen here; kept for the meaning window, which loads when opened
      if (code !== 'ar') {
        Store.set('quran-translation-follow', code);
        Store.set('quran-translation-lang', code);
        document.dispatchEvent(new CustomEvent('ui:chosen', { detail: code }));
        document.dispatchEvent(new CustomEvent('meaning:lang', { detail: code }));
      }
      app.changed();
    });
  }

  global.LangMenu = {
    init: init,
  };
}(window));
