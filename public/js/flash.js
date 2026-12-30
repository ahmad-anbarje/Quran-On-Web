/**
 * The ayah a search or a link asked for, marked on its page for a moment.
 */
(function (global) {
  'use strict';

  /* The ayah asked for, marked on the page it was found on, briefly, as the app
     flashes it rather than leaving it marked.

     Drawn as one band a line, behind the words, rather than as a wash on each:
     the mushaf justifies a line by spacing its words, so the gaps are not text
     and cannot be painted — per-word washes leave the spaces empty and double
     in colour wherever two of them meet.

     Waits for a sheet that is ready, not merely built: a page's lines are held
     invisible until its font has arrived and the fit has run, and a flash spent
     behind that is one the reader never sees. */
  function ayah(key) {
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

      drawBands(words);
    }());
  }

  /** One band a line, spanning the words of the ayah that sit on it. */
  function drawBands(words) {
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

  global.Flash = {
    ayah: ayah,
  };
}(window));
