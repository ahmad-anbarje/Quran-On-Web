/* Every path in Quran_Data: what it is for, how it got there, and which apps ship it */
(function () {
  'use strict';
  var parts = window.DataParts, $ = parts.$, el = parts.el, link = parts.link, row = parts.row;
  var APPS = [['web', 'Website'], ['android', 'Android'], ['ios', 'iOS']];
  // Only the local server can open folders
  var canOpen = false;

  function place(path) {
    if (!canOpen) return el('span', null, path);
    var b = el('button', 'place', path);
    b.type = 'button';
    b.title = 'Open folder';
    b.addEventListener('click', function () { fetch('open?path=' + encodeURIComponent(path), { method: 'POST' }); });
    return b;
  }

  function origin(o, byId) {
    if (o.hand) return ['By hand', el('small', null, o.hand)];
    if (o.source) {
      var s = byId[o.source], note = o.note || s.verified;
      return [link(s.from[0], s.name)].concat(note ? el('small', null, note) : []);
    }
    var from = (o.from || []).map(function (x) { return byId[x] ? link(byId[x].from[0], byId[x].name) : /^https:/.test(x) ? link(x) : place(x); });
    return [el('div', 'lines', from), el('small', null, 'made by ' + o.made.replace(/^tools\//, ''))];
  }

  function usedBy(used) {
    var names = APPS.filter(function (a) { return used && used[a[0]]; })
      .map(function (a) { return a[1] + (used[a[0]] === 'part' ? ' (some)' : ''); });
    return names.join(', ') || 'Builds only';
  }

  function filter() {
    var words = $('find').value.trim().toLowerCase(), app = $('app').value;
    document.querySelectorAll('#origins tr[data-apps]').forEach(function (tr) {
      tr.hidden = !tr.textContent.toLowerCase().includes(words) || !!app && !tr.dataset.apps.split(' ').includes(app);
    });
  }

  function show(origins, sources) {
    var byId = {};
    sources.forEach(function (s) { byId[s.id] = s; });
    $('origins').replaceChildren(row(['File', 'Used for', 'From', 'Used by'], 'th'));
    origins.forEach(function (o) {
      var tr = row([place(o.path), o.use, origin(o, byId), usedBy(o.used)]);
      tr.dataset.apps = Object.keys(o.used || {}).join(' ') || 'none';
      $('origins').append(tr);
    });
    filter();
  }

  [['', 'Used by any']].concat(APPS, [['none', 'Builds only']]).forEach(function (a) { $('app').append(new Option(a[1], a[0])); });
  $('find').addEventListener('input', filter);
  $('app').addEventListener('change', filter);

  window.DataFiles = {
    show: show,
    ready: !['localhost', '127.0.0.1'].includes(location.hostname) ? Promise.resolve()
      : fetch('open').then(function (r) { canOpen = r.status === 204; }, function () {}),
  };
})();
