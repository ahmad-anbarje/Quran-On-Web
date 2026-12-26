/* What the page's two halves draw with */
(function () {
  'use strict';

  /** An element with its class and what it holds: text, a node, or a list of them. */
  function el(tag, cls, inside) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    [].concat(inside == null ? [] : inside).forEach(function (one) { e.append(one); });
    return e;
  }

  function link(href, text) {
    var a = el('a', null, text || href.replace(/^https?:\/\//, '').replace(/\/$/, ''));
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  function row(cells, tag) {
    return el('tr', null, cells.map(function (c) { return c instanceof HTMLTableCellElement ? c : el(tag || 'td', null, c); }));
  }

  window.DataParts = { $: function (id) { return document.getElementById(id); }, el: el, link: link, row: row };
})();
