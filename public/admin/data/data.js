/* The data sources' check, drawn from report.json (the MCP service's /updates, behind the admin password) */
(function () {
  'use strict';
  var parts = window.DataParts, $ = parts.$, el = parts.el, link = parts.link, row = parts.row;
  var STATE = { update: 'Update', new: 'Something new', error: 'Not reached', current: 'Up to date', unchecked: 'Not checkable', waiting: 'Not checked' };
  // The sources' order, by the first folder in Quran_Data each feeds
  var ORDER = ['data/quran/', 'data/mushaf/', 'sources/mushaf/', 'data/translations/', 'data/tafsir/', 'data/words/', 'data/recitation/'];
  // Asked again by itself when the last answer is older
  var STALE_MS = 24 * 3600e3;

  var many = function (n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); };
  var day = function (iso) { return new Date(iso + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  /** Dates as people write them, inside any text. */
  var said = function (text) { return (text || '').replace(/\d{4}-\d\d-\d\d/g, day); };
  /** A file's id as a name: french_rashid is French, rashid. */
  var named = function (item) {
    if (!/^[a-z]+([_-][a-z]+)+$/.test(item)) return item;
    var words = item.split(/[_-]/).map(function (w) { return w[0].toUpperCase() + w.slice(1); });
    return item.includes('_') ? words[0] + ' (' + words.slice(1).join(' ') + ')' : words.join(' ');
  };

  function placeOf(source, origins) {
    var fed = origins.filter(function (o) { return o.source === source.id; });
    return ORDER.findIndex(function (folder) { return fed.some(function (o) { return o.path.startsWith(folder); }); });
  }

  /** A source by what it gives, then where, for its name is "where: what". */
  function title(s) {
    var at = s.name.indexOf(': '), what = s.name.slice(at + 2);
    return [what[0].toUpperCase() + what.slice(1) + ' ', el('span', 'from', link(s.url || s.from[0], s.name.slice(0, at)))];
  }

  // --- what waits ---

  function item(name, side) {
    return el('li', null, [el('span', null, name)].concat(side ? el('small', null, side) : []));
  }

  function waiting(s) {
    var lines = s.updates.map(function (u) {
      var from = /^\d{4}-/.test(u.latest) ? said(u.have) + ' → ' + said(u.latest) : u.have + ' → ' + u.latest;
      return item(named(u.item), [said(from), u.detail].filter(Boolean).join(' · '));
    }).concat(s.news.map(function (n) {
      return item(['New: ' + named(n.item)], /^https?:/.test(n.detail) ? link(n.detail) : n.detail);
    }));
    var steps = el('details', null, [el('summary', null, 'How to take it'),
      el('pre', null, s.take + '\nnode tools/check-updates.js --took ' + s.id + '\npython tools/sync.py all')]);
    return el('section', 'panel wait', [el('h3', null, title(s)), el('ul', null, lines), steps]);
  }

  // --- every source, a line each ---

  function sources(list, origins) {
    var lines = list.slice().sort(function (a, b) { return placeOf(a, origins) - placeOf(b, origins); }).map(function (s) {
      var status = s.status || 'waiting', state = el('span', 'state ' + status, STATE[status]);
      // An address is no help to read; it is there to look into
      if (s.errors) state.title = s.errors.join('\n');
      return row([title(s), said(s.ours).replace(/^taken /, ''), state]);
    });
    $('sources').replaceChildren.apply($('sources'), [row(['What', 'Our copy', 'State'], 'th')].concat(lines));
  }

  // --- the page ---

  function verdict(r) {
    var sum = function (key) { return r.sources.reduce(function (n, s) { return n + s[key].length; }, 0); };
    var updates = sum('updates'), news = sum('news'), missed = r.sources.filter(function (s) { return s.errors.length; }).length;
    var told = [updates && many(updates, 'update') + ' to take', news && many(news, 'new item'), missed && many(missed, 'source') + ' not reached, try again later'].filter(Boolean);
    $('verdict').className = updates || news ? 'update' : missed ? 'error' : 'current';
    $('verdict').textContent = told.join(' · ') || 'Everything is up to date';
    $('when').textContent = 'Checked ' + new Date(r.checked).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function show(r) {
    window.DataFiles.show(r.origins, r.sources);
    sources(r.sources, r.origins);
    if (!r.checked) return;
    verdict(r);
    var due = r.sources.filter(function (s) { return s.updates.length || s.news.length; });
    $('waiting').replaceChildren.apply($('waiting'), due.map(waiting));
  }

  function load(run) {
    var button = $('run');
    button.disabled = true;
    if (run) { button.textContent = 'Checking…'; $('when').textContent = 'Asking every source, about 30 seconds.'; }
    return fetch('report.json' + (run ? '?run' : ''), { cache: 'no-store' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (r) { show(r); return r; })
      .catch(function (e) { $('when').textContent = 'The check failed: ' + e.message; })
      .then(function (r) { button.disabled = false; button.textContent = 'Check now'; return r; });
  }

  $('run').addEventListener('click', function () { load(true); });
  window.DataFiles.ready.then(function () { return load(false); }).then(function (r) {
    if (r && !(Date.now() - new Date(r.checked || 0) < STALE_MS)) load(true);
  });
})();
