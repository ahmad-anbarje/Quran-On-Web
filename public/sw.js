/**
 * Offline reading.
 *
 * One font per page — 604 of them, 96 MB — so a bad connection loses the
 * glyphs while the markup arrives. Two caches, and the split is the design:
 *
 *   A page's font is answered from the cache and only fetched when missing.
 *   Page 42's font will not be revised, and the fonts are the 96 MB.
 *
 *   Everything else goes to the network first. None of those files carry a
 *   hash in their name, so cache-first would mean a fixed stylesheet never
 *   reaching anyone who had been here before.
 *
 * Bumping VERSION retires both caches, which is the escape hatch.
 */

const VERSION = 'v4';

/* The mushaf is 604 pages, and that is the whole of what may be asked for. */
const PAGES = 604;
const SHELL = 'quran-shell-' + VERSION;    /* network-first, cache as fallback */
const ASSETS = 'quran-assets-' + VERSION;  /* cache-first, never revalidated */

/* Enough to open the reader with no network at all, with what the page itself
   names: see shellFiles(). The weight is in the pages' fonts, and those arrive
   as pages are read or when the reader asks for them outright. */
const SHELL_FILES = ['/', '/index.html', '/data/surahs.json', '/data/recitations.json'];

function matches(text, pattern) {
  const out = [];
  text.replace(pattern, (all, found) => { out.push(found); return all; });
  return out;
}

/* The page's scripts and styles, and the fonts its styles name. Read from the
   page, not listed here: each is asked for at an address with ?v= in it, and
   a copy kept at any other address is never found. */
async function shellFiles() {
  const text = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    return res.text();
  };
  const own = matches(await text('/index.html'), /(?:src|href)="(\/(?:js|css)\/[^"]+)"/g);
  const styles = own.filter((f) => f.startsWith('/css/'));
  const fonts = await Promise.all(styles.map(async (f) =>
    matches(await text(f), /url\(["']?(\.\.\/fonts\/[^)"']+)/g)
      .map((rel) => { const u = new URL(rel, new URL(f, self.location.origin)); return u.pathname + u.search; })));
  return SHELL_FILES.concat(own, ...fonts);
}

const mushafData = (version) => '/data/mushaf-' + version + '.json';

/* Keep the shell, and an edition's layout where one is asked for. Resolves how
   many files could not be kept: one that 404s costs that file, not the rest. */
async function keepShell(version) {
  const files = new Set(await shellFiles());
  if (version) files.add(mushafData(version));
  const cache = await caches.open(SHELL);
  const kept = await Promise.allSettled([...files].map((f) => cache.add(f)));
  return kept.filter((k) => k.status === 'rejected').length;
}

/* Immutable by nature: a page's font, and nothing else. The mushaf data is sent
   with must-revalidate, so a correction reaches everyone; the network-first path
   caches it and falls back to that copy offline. */
function isImmutable(url) {
  return url.pathname.startsWith('/fonts/');
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    keepShell()
      // Offline support is worth having without it: pages opened are kept as they are read
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  /* The recordings live on another host and are gigabytes. They are the
     browser's business, not ours — and range requests through a cache are a
     good way to break seeking. */
  if (url.origin !== self.location.origin) return;

  if (isImmutable(url)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(ASSETS).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit
        /* An unvisited page with nothing cached: answer with the reader
           itself, which knows how to draw any surah once its font is in. */
        || (req.mode === 'navigate' ? caches.match('/index.html') : undefined)))
  );
});

/* Take a list of pages and put their fonts in the cache, reporting progress:
   96 MB with no sign of movement is indistinguishable from nothing happening.
   Files already held are skipped, so a cancelled run resumes. */
/* The edition the reader draws, of the two it may save: plain v4, or Tajweed */
const edition = (v) => (v === 'tj' ? 'tj' : 'v4');

/* Counts the times the reader has asked for the space back: a run begun before stops there */
let clears = 0;

async function cachePages(asked, port, version) {
  /* Only page numbers, and only real ones: the url below is built by joining
     strings, and a list without a ceiling is a loop that never ends. */
  const seen = new Set();
  const pages = [];
  for (const p of Array.isArray(asked) ? asked : []) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 1 || n > PAGES || seen.has(n)) continue;
    seen.add(n);
    pages.push(n);
  }

  const cache = await caches.open(ASSETS);
  let done = 0, added = 0, failed = 0;
  const begun = clears;

  // Fonts alone open nothing: the whole mushaf means the reader and its layout too
  if (pages.length === PAGES) failed += await keepShell(version).catch(() => 1);

  for (const page of pages) {
    if (clears !== begun) return;
    // The plain edition's ayah medallions come from a face of their own, kept beside the page's
    const urls = ['/fonts/' + version + '/p' + page + '.woff2'];
    if (version === 'v4') urls.push('/fonts/tjb/p' + page + '.woff2');
    try {
      let fresh = false;
      for (const url of urls) {
        if (await cache.match(url)) continue;
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status);
        await cache.put(url, res);
        fresh = true;
      }
      done++;
      if (fresh) added++;
    } catch (err) { failed++; }

    if (port && (done + failed) % 5 === 0) {
      port.postMessage({ type: 'progress', done: done + failed, total: pages.length });
    }
  }

  if (port) port.postMessage({ type: 'done', cached: done, added, failed, total: pages.length });
}

self.addEventListener('message', (e) => {
  const msg = e.data || {};
  const port = e.ports && e.ports[0];

  if (msg.type === 'cache-pages') {
    e.waitUntil(cachePages(msg.pages || [], port, edition(msg.version)));
  } else if (msg.type === 'clear') {
    clears++;
    e.waitUntil(caches.keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => port && port.postMessage({ type: 'cleared' })));
  } else if (msg.type === 'usage') {
    /* Page fonts only. The reader asks this to decide whether the mushaf is
       already complete, and counting the odd data file alongside them would
       make 604 arrive early. */
    const version = edition(msg.version);
    e.waitUntil(Promise.all([caches.open(ASSETS).then((c) => c.keys()), caches.match(mushafData(version))])
      .then(([keys, data]) => {
        const fonts = keys.filter((r) => new URL(r.url).pathname.startsWith('/fonts/' + version + '/'));
        if (port) port.postMessage({ type: 'usage', fonts: fonts.length, data: !!data, files: keys.length });
      }));
  }
});
