/**
 * The two buttons that turn the page: what they say, and where they stand
 * beside the sheet without ever sitting on it.
 *
 * The reader (app.js) lends the reading mode through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  /** mode() */
  function init(host) {
    app = host;
    watchSheetWidth();

    /* The label opens away from the page, turned round where that would put it
       off screen. Checked as the pointer arrives, since all three inputs move. */
    $('#page-nav').on('mouseenter', 'button', function () {
      var $t = $(this).children('.tip');
      if (!$t.length) return;
      $t.removeClass('tip-flip');
      var r = $t[0].getBoundingClientRect();
      if (r.left < 4 || r.right > window.innerWidth - 4) $t.addClass('tip-flip');
    });
  }

  // --- what they say ---

  /* Only the turn buttons still need a tooltip. Every setting is a row with
     its name and current value written on it, which is the point: a touch
     screen has no hover to reveal anything with. */
  /* A spread turns sideways, a single page scrolls, so the key differs. Built
     from the same rule the keyboard handler uses, so it says the right one. */
  function turnKey(dir) {
    if (app.mode() === 'spread') return dir > 0 ? '\u2190' : '\u2192';
    return dir > 0 ? '\u2193' : '\u2191';
  }

  /* Built as a node rather than an attribute so the key can be drawn as a key.
     Refilled, not rebuilt: a new node would throw away the fade. */
  function tips() {
    var lang = I18n.lang() === 'ar' ? 'ar' : 'en';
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
  }

  // --- where they stand ---

  /* The turners flank the page, so CSS needs the sheet's width: --m-size
     resolves against a container query only inside #ayahs-container. */
  function publishSheetWidth() {
    /* Asked first and outside everything below: a run that bailed early used
       to take the recheck with it, and the bailed verdict stood. */
    scheduleFit();

    var want = app.mode() === 'spread' ? 2 : 1, w = 0, n = 0;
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
    var key = window.innerWidth + 'x' + window.innerHeight + app.mode() + getComputedStyle(document.documentElement).getPropertyValue('--quran-scale');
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

  global.Turners = {
    init: init,
    tips: tips,
    fit: scheduleFit,
    measure: publishSheetWidth,
  };
}(window));
