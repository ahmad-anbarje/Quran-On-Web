/* The data sources' check, drawn from report.json (the MCP service's /updates, behind the admin password) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LABEL = { update: 'update', new: 'new', error: 'not reached', current: 'current', unchecked: 'not checkable' };
  var ORDER = { update: 0, new: 1, error: 2, current: 3, unchecked: 4 };

  var el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function link(href, text) {
    var a = el('a', null, text || href);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  /** A cell: text, a node, or text with a smaller line under it. */
  function cell(content, cls, small) {
    var td = el('td', cls);
    if (content && content.nodeType) td.appendChild(content);
    else td.textContent = content == null ? '' : content;
    if (small) td.appendChild(el('small', null, small));
    return td;
  }

  /** A table from its heads and rows of cells. */
  function table(heads, rows) {
    var t = el('table');
    var head = el('tr');
    heads.forEach(function (h) { head.appendChild(el('th', null, h)); });
    t.appendChild(head);
    rows.forEach(function (r) { t.appendChild(r); });
    return t;
  }

  function row(cells) {
    var tr = el('tr');
    cells.forEach(function (c) { tr.appendChild(c); });
    return tr;
  }

  var hasDetails = function (s) {
    return s.updates.length || s.news.length || s.errors.length || (s.undated && s.undated.length);
  };

  function overview(sources, origins) {
    var rows = sources.map(function (s) {
      var name = s.url ? link(s.url, s.name) : document.createTextNode(s.name);
      var tr = row([
        cell(el('span', 'badge ' + s.status, LABEL[s.status] || s.status)),
        cell(name),
        cell(places(origins.filter(function (o) { return o.source === s.id; }).map(function (o) { return o.path; }))),
        cell(s.ours, 'n'),
        cell(s.now, 'n' + (s.status === 'update' || s.status === 'new' ? ' later' : '')),
      ]);
      if (hasDetails(s)) {
        tr.className = 'go';
        tr.title = 'Show the details';
        tr.addEventListener('click', function (e) {
          if (e.target.tagName === 'A') return;
          $('d-' + s.id).scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
      return tr;
    });
    var t = $('overview');
    t.replaceWith(table(['Status', 'Source', 'Files', 'Ours', 'Now'], rows));
    t = document.querySelector('.wide table');
    t.id = 'overview';
  }

  // Set when the local server can open folders; the live site cannot
  var canOpen = false;
  var FOLDER = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

  var LINK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>';

  /** A Quran_Data path, shown as label or itself; locally a button that opens its folder. */
  function place(where, label) {
    if (!canOpen) return el('span', null, label || where);
    var b = el('button', 'place');
    b.type = 'button';
    b.title = 'Open folder';
    b.innerHTML = FOLDER;
    b.appendChild(el('span', null, label || where));
    b.addEventListener('click', function () {
      fetch('open?path=' + encodeURIComponent(where), { method: 'POST' });
    });
    return b;
  }

  /** Where a source's files sit in Quran_Data, a line each. */
  function places(paths) {
    var box = el('div', 'lines');
    paths.forEach(function (g) { box.appendChild(place(g)); });
    return box;
  }

  /** A web address with its icon, shown as label or as itself without its scheme. */
  function address(url, label) {
    var a = link(url, ' ');
    a.className = 'place';
    a.innerHTML = LINK;
    a.appendChild(el('span', null, label || url.replace(/^https?:\/\//, '').replace(/\/$/, '')));
    return a;
  }

  function addresses(urls) {
    var box = el('div', 'lines');
    (urls || []).forEach(function (u) { box.appendChild(address(u)); });
    return box;
  }

  /** What a file is made from: other files in Quran_Data, a source by name, or a web address. */
  function inputs(list, byId) {
    var box = el('div', 'lines');
    list.forEach(function (x) {
      box.appendChild(byId[x] ? address(byId[x].from[0], byId[x].name) : /^https:/.test(x) ? address(x) : place(x));
    });
    return box;
  }

  var APPS = [['web', 'Website'], ['android', 'Android'], ['ios', 'iOS']];

  /** The apps that ship a path's files, "some" where an app takes only part of them. */
  function usedBy(used) {
    var box = el('div', 'lines');
    APPS.forEach(function (a) {
      if (!used || !used[a[0]]) return;
      var line = el('span', 'app', a[1]);
      if (used[a[0]] === 'part') line.appendChild(el('small', null, 'some'));
      box.appendChild(line);
    });
    if (!box.firstChild) box.appendChild(el('span', 'none', 'Builds only'));
    return box;
  }

  /** Every path in Quran_Data, grouped by its folder, with how it got there and from where. */
  function files(origins, sources) {
    var byId = {};
    sources.forEach(function (s) { byId[s.id] = s; });
    var rows = [], group = null;
    origins.forEach(function (o) {
      var g = o.path.split('/').slice(0, 2).join('/');
      if (g !== group) {
        group = g;
        var head = el('tr', 'group');
        var td = el('td', null, g + '/');
        td.colSpan = 5;
        head.appendChild(td);
        rows.push(head);
      }
      var how, from, kind;
      if (o.source) {
        kind = 'got';
        var s = byId[o.source];
        how = cell(el('span', 'kind got', 'Downloaded'));
        from = cell(addresses(s.from), null, o.note || s.verified || null);
      } else if (o.made) {
        kind = 'made';
        how = cell(el('span', 'kind made', 'Made'), null, o.made.replace(/^tools\//, ''));
        from = cell(inputs(o.from || [], byId));
      } else {
        kind = 'hand';
        how = cell(el('span', 'kind hand', 'By hand'));
        from = cell(o.hand);
      }
      var at = el('div', 'lines');
      at.appendChild(place(o.path, o.path.slice(g.length + 1)));
      var tr = row([cell(at), cell(o.use, 'use'), how, from, cell(usedBy(o.used))]);
      tr.dataset.kind = kind;
      tr.dataset.file = o.path.toLowerCase();
      tr.dataset.use = (o.use || '').toLowerCase();
      tr.dataset.from = from.textContent.toLowerCase();
      tr.dataset.used = Object.keys(o.used || {}).join(' ') || 'none';
      rows.push(tr);
    });
    var t = table(['File', 'Used for', 'How', 'From', 'Used by'], rows);
    t.firstChild.after(filterRow(rows));
    var box = $('origins');
    box.textContent = '';
    box.appendChild(t);
    filter();
  }

  // --- a filter under each column: words for File, Used for and From, a choice for How and Used by ---
  var wanted = { file: '', use: '', kind: '', from: '', used: '' };
  var HOW = [['got', 'Downloaded'], ['made', 'Made'], ['hand', 'By hand']];
  var USED = APPS.concat([['none', 'Builds only']]);

  function search(key) {
    var i = el('input');
    i.type = 'search';
    i.placeholder = 'Filter';
    i.value = wanted[key];
    i.addEventListener('input', function () { wanted[key] = i.value.trim().toLowerCase(); filter(); });
    return i;
  }

  function choice(key, options, rows) {
    var sel = el('select');
    var count = function (v) {
      return rows.filter(function (r) { return r.dataset[key] && (!v || r.dataset[key].split(' ').indexOf(v) >= 0); }).length;
    };
    [['', 'All']].concat(options).forEach(function (o) {
      var opt = el('option', null, o[1] + ' (' + count(o[0]) + ')');
      opt.value = o[0];
      sel.appendChild(opt);
    });
    sel.value = wanted[key];
    sel.addEventListener('change', function () { wanted[key] = sel.value; filter(); });
    return sel;
  }

  function filterRow(rows) {
    var tr = el('tr', 'colfilter');
    [search('file'), search('use'), choice('kind', HOW, rows), search('from'), choice('used', USED, rows)].forEach(function (c) {
      var td = el('td');
      td.appendChild(c);
      tr.appendChild(td);
    });
    return tr;
  }

  /** Hides the rows that do not match, and a folder's heading when none of its rows is left. */
  function filter() {
    var head = null, any = false;
    [].forEach.call(document.querySelectorAll('#origins tr'), function (tr) {
      if (tr.classList.contains('group')) {
        if (head) head.hidden = !any;
        head = tr;
        any = false;
        return;
      }
      if (!tr.dataset.kind) return;
      var d = tr.dataset;
      var on = d.file.indexOf(wanted.file) >= 0 && d.use.indexOf(wanted.use) >= 0 && d.from.indexOf(wanted.from) >= 0 &&
        (!wanted.kind || d.kind === wanted.kind) && (!wanted.used || d.used.split(' ').indexOf(wanted.used) >= 0);
      tr.hidden = !on;
      any = any || on;
    });
    if (head) head.hidden = !any;
  }

  function details(s) {
    var box = el('section');
    var h = el('h2', 'sec', s.name);
    h.id = 'd-' + s.id;
    box.appendChild(h);

    if (s.updates.length) {
      box.appendChild(el('h3', null, 'Updated (' + s.updates.length + ')'));
      box.appendChild(table(['Item', 'Ours', 'Now', 'Note'], s.updates.map(function (u) {
        return row([cell(u.item), cell(u.have, 'n'), cell(u.latest, 'n later'), cell(u.detail || '')]);
      })));
    }
    if (s.news.length) {
      box.appendChild(el('h3', null, 'New (' + s.news.length + ')'));
      box.appendChild(table(['Item', 'Where'], s.news.map(function (n) {
        var where = n.detail && /^https?:/.test(n.detail) ? link(n.detail) : n.detail || '';
        return row([cell(n.item), cell(where)]);
      })));
    }
    if (s.undated && s.undated.length) {
      box.appendChild(el('h3', null, 'No date (' + s.undated.length + ')'));
      box.appendChild(table(['Item', 'Why'], s.undated.map(function (k) {
        return row([cell(k), cell('The source gives no date')]);
      })));
    }
    if (s.errors.length) {
      box.appendChild(el('h3', null, 'Not reached (' + s.errors.length + ')'));
      box.appendChild(table(['Error'], s.errors.map(function (e) { return row([cell(e, 'err')]); })));
    }
    if (s.updates.length || s.news.length) {
      var take = el('div', 'take');
      take.appendChild(el('h3', null, 'How to take it'));
      take.appendChild(el('code', null, s.take + '\nnode tools/check-updates.js --took ' + s.id + '\npython tools/sync.py all'));
      box.appendChild(take);
    }
    return box;
  }

  function show(r) {
    files(r.origins || [], r.sources);
    if (!r.checked) {
      $('when').textContent = 'Not checked yet.';
      return;
    }
    $('when').textContent = 'Checked ' + new Date(r.checked).toLocaleString();
    $('all').hidden = false;
    var sources = r.sources.slice().sort(function (a, b) { return ORDER[a.status] - ORDER[b.status]; });
    var count = function (k) { return sources.filter(function (s) { return s.status === k; }).length; };

    var cards = $('cards');
    cards.textContent = '';
    [['update', 'with updates'], ['new', 'with something new'], ['error', 'not reached'], ['current', 'current']].forEach(function (c) {
      var card = el('div', 'card ' + c[0]);
      card.appendChild(el('b', null, String(count(c[0]))));
      card.appendChild(el('span', null, c[1]));
      cards.appendChild(card);
    });

    overview(sources, r.origins || []);
    var list = $('details');
    list.textContent = '';
    sources.filter(hasDetails).forEach(function (s) { list.appendChild(details(s)); });
  }

  function load(run) {
    var button = $('run');
    button.disabled = true;
    if (run) { button.textContent = 'Checking…'; $('when').textContent = 'Checking, about 30 seconds.'; }
    fetch('report.json' + (run ? '?run' : ''), { cache: 'no-store' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(show)
      .catch(function (e) { $('when').textContent = 'Check failed: ' + e.message; })
      .then(function () { button.disabled = false; button.textContent = 'Check for updates'; });
  }

  $('run').addEventListener('click', function () { load(true); });
  fetch('open').then(function (r) { canOpen = r.status === 204; }, function () {}).then(function () { load(false); });
})();
