/**
 * A page as it stands before its lines are drawn: the ribbon, the running head,
 * the empty box the mushaf fills (leaves.js) and the folio at the foot.
 *
 * The reader (app.js) lends the page data and which surah and juz a page is in
 * through init().
 */
(function (global) {
  'use strict';

  /* What the reader lends: see init */
  var app = null;

  /** data(), quran(), surahOfPage(), juzOfPage() */
  function init(host) { app = host; }

  /* The name the running head carries: the surah the page opens in. A page
     that opens with a surah's own title needs no name above it, and where
     several start there is no one surah to name. */
  function headOfPage(p) {
    var lines = app.data().pages[p] || [];
    var titles = [], first = null;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].t === 'surah') titles.push(lines[i]);
      if (!first && (lines[i].t === 'surah' || lines[i].t === 'ayah')) first = lines[i];
    }
    if (titles.length > 1) return null;
    if (!titles.length) return app.surahOfPage(p);
    if (first === titles[0]) return null;
    return app.quran()[titles[0].s - 2] || null;   // the surah the title interrupts
  }

  function make(p) {
    var section = document.createElement('section');
    section.className = 'page-section' + (Saved.has(p) ? ' saved' : '');
    section.setAttribute('data-page', p);

    /* Bookmark ribbon: hung off the top edge, above everything the sheet
       prints, so it can never crowd the type. */
    var ribbon = document.createElement('button');
    ribbon.className = 'page-ribbon';
    ribbon.setAttribute('data-page', p);
    ribbon.title = T('حفظ الصفحة', 'Bookmark this page');
    section.appendChild(ribbon);

    /* The running head a printed mushaf carries: juz on the reading side,
       the surah in the middle, the folio on the other side. */
    var ps = headOfPage(p);
    var j = app.juzOfPage(p);
    var head = document.createElement('div');
    head.className = 'page-head';
    head.innerHTML =
      '<span class="page-label ph-juz">' +
        T('الجزء {n}', 'Juz {n}', { n: Fmt.num(j) }) + '</span>' +
      /* The name in the mushaf's own ornamental face. Named for a screen
         reader, since the glyphs are private-use and read as nothing. A page
         that opens on its surah's own title has no name in the head. */
      (ps
        ? '<span class="page-label ph-surah" role="img" aria-label="' +
            Fmt.esc(ps.full) + '">' + Mushaf.surahTitle(ps.id) + '</span>'
        : '<span class="page-label ph-surah"></span>') +
      '<span class="page-label ph-page">' +
        T('الصفحة {n}', 'Page {n}', { n: Fmt.num(p) }) + '</span>';
    section.appendChild(head);

    /* Only the line count varies by page; how wide a line is drawn is the
       same throughout, so it is set once on the container the type size is
       worked out on. */
    section.style.setProperty('--m-lines', app.data().pages[p].length);

    /* The shell only; the lines are built when the page comes into reach.
       Building all 6400 words of Al-Baqarah up front is what made it crawl. */
    section.appendChild(Mushaf.createBox());

    var foot = document.createElement('div');
    foot.className = 'page-footer';
    foot.innerHTML = '<span class="page-label">' + Fmt.num(p) + '</span>';
    section.appendChild(foot);
    return section;
  }

  /** The words on every page, in the language now read. */
  function relabel() {
    $('.page-section[data-page]').each(function () {
      var p = +this.getAttribute('data-page');
      $(this).find('.ph-juz').text(T('الجزء {n}', 'Juz {n}', { n: Fmt.num(app.juzOfPage(p)) }));
      $(this).find('.ph-page').text(T('الصفحة {n}', 'Page {n}', { n: Fmt.num(p) }));
      $(this).find('.page-ribbon').attr('title', T('حفظ الصفحة', 'Bookmark this page'));
    });
  }

  global.Sheet = {
    init: init,
    make: make,
    relabel: relabel,
  };
}(window));
