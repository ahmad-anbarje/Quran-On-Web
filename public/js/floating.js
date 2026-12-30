/**
 * A window standing over the page, carried by its bar: the player's menu and
 * the meaning window.
 */
(function (global) {
  'use strict';

  var PAD = 8;

  /** Put it where asked, or as near as keeps it on the screen; span is the width it may use. */
  function place(box, left, top, span) {
    var r = box.getBoundingClientRect();
    var from = span ? span.from : 0, to = span ? span.to : window.innerWidth;
    box.style.left = Math.max(from + PAD, Math.min(to - r.width - PAD, left)) + 'px';
    box.style.top = Math.max(PAD, Math.min(window.innerHeight - r.height - PAD, top)) + 'px';
  }

  /**
   * Let it be carried by its bar.
   *   fixed()        whether it has to stay where it is just now
   *   moving         the class it wears on the way
   *   to(left, top)  where it is being carried
   */
  function carry(bar, box, how) {
    var from = null, was = null;
    bar.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button') || how.fixed()) return;
      var r = box.getBoundingClientRect();
      from = { x: e.clientX, y: e.clientY };
      was = { x: r.left, y: r.top };
      // Keeps hold when the pointer runs off the bar; throws, harmlessly, when it is already gone
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
      box.classList.add(how.moving);
      e.preventDefault();                          // no text selection on the way
    });
    bar.addEventListener('pointermove', function (e) {
      if (from) how.to(was.x + e.clientX - from.x, was.y + e.clientY - from.y);
    });
    var end = function () { from = null; box.classList.remove(how.moving); };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }

  global.Floating = {
    place: place,
    carry: carry,
  };
}(window));
