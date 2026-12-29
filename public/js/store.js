/**
 * What the browser keeps for the reader: settings, the last page, saved pages.
 *
 * A browser may refuse to keep anything, or be full. Reading goes on either
 * way, so a refusal reads as nothing kept and never throws.
 */
(function (global) {
  'use strict';

  function get(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function set(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* refused or full */ }
  }
  function remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* refused */ }
  }

  /** Forget every key of the site's own. */
  function clear() {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('quran-') === 0) remove(k); });
    } catch (e) { /* refused: nothing was kept */ }
  }

  global.Store = { get: get, set: set, remove: remove, clear: clear };
}(window));
