/**
 * How the reader writes a number and puts a value from the data into markup.
 */
(function (global) {
  'use strict';

  function ar(n) {
    return String(n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; });
  }

  /** In the digits of the language the site is read in. */
  function num(n) { return I18n.lang() === 'ar' ? ar(n) : String(n); }

  /** Safe in an attribute as in text. */
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  global.Fmt = {
    ar: ar,
    num: num,
    esc: esc,
  };
}(window));
