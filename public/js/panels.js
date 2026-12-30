/**
 * The panels that open over the page, one at a time: saved pages, help, the
 * feedback form and using the site with an AI assistant.
 *
 * The reader (app.js) lends its language, whether the index is open and the
 * counting of events through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  var sayFeedback = null;

  function show(which) {
    if (which === 'saved') Saved.render();
    $('#bookmarks-panel').prop('hidden', which !== 'saved');
    $('#help-panel').prop('hidden', which !== 'help');
    $('#feedback-panel').prop('hidden', which !== 'feedback');
    $('#ai-panel').prop('hidden', which !== 'ai');
    $('#btn-bookmarks').toggleClass('on', which === 'saved');
    $('#btn-help').toggleClass('on', which === 'help');
    $('#btn-feedback').toggleClass('on', which === 'feedback');
    if (which === 'feedback') sayFeedback();
    $('#overlay').prop('hidden', !(which || app.sideOpen()));
  }

  /** lang(), sideOpen(), track() */
  function init(host) {
    app = host;

    $('#btn-bookmarks').on('click', function () {
      show($('#bookmarks-panel').prop('hidden') ? 'saved' : null);
    });
    $('#btn-help').on('click', function () {
      show($('#help-panel').prop('hidden') ? 'help' : null);
    });
    $('#btn-feedback').on('click', function () {
      show($('#feedback-panel').prop('hidden') ? 'feedback' : null);
    });
    $('#btn-ai').on('click', function () {
      show($('#ai-panel').prop('hidden') ? 'ai' : null);
      app.track('ai-panel');
    });
    $('#btn-close-bookmarks, #btn-close-help, #btn-close-feedback, #btn-close-ai').on('click', function () { show(null); });

    /* The server's address, copied; where the clipboard is refused, selected for the reader to copy */
    $('#btn-ai-copy').on('click', function () {
      var box = $('#ai-url')[0], btn = this;
      function done() {
        $(btn).find('.lang-ar').text('تم النسخ');
        $(btn).find('.lang-en').text(T('تم النسخ', 'Copied'));
        app.track('ai-copy');
      }
      box.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(box.value).then(done, function () { /* left selected */ });
      } else if (document.execCommand && document.execCommand('copy')) done();
    });

    /* The feedback form: report.js */
    sayFeedback = Report.init({
      lang       : app.lang,
      theme      : Settings.theme,
      themeChoice: Settings.themeChoice,
    });
    $('#btn-saved-corner').on('click', function () { $('#btn-bookmarks').trigger('click'); });
  }

  global.Panels = {
    init: init,
    show: show,
  };
}(window));
