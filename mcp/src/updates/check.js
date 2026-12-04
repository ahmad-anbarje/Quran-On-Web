/**
 * Asks each source in sources.json what it has now and compares it with what we took: what of ours has a newer
 * version (an update), and what a source offers that we do not take yet (new). It reads and never writes.
 *
 * The same file runs in the terminal (tools/check-updates.js) and behind the website's admin page (the MCP service's
 * /updates), so both report alike; tools/sync.py copies it to the website with sources.json.
 */
'use strict';

const AGENT = { 'User-Agent': 'readqurantoday-data-check' };
const PARALLEL = 8;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

// --- reading the sources ---

class Missing extends Error {}

async function get(url, method = 'GET') {
  const r = await fetch(url, { method, headers: AGENT, redirect: 'follow' });
  if (r.status === 404) throw new Missing(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}
const json = async (url) => (await get(url)).json();
const text = async (url) => (await get(url)).text();

/** A date as yyyy-mm-dd, from "February 12, 2021", an HTTP date or an ISO time. */
function day(value) {
  const d = new Date(value);
  return isNaN(d) ? null : d.toISOString().slice(0, 10);
}

/** The latest "Month D, YYYY" on a page, as yyyy-mm-dd: read as written, not shifted by the reader's time zone. */
function latestDate(page) {
  const found = [...page.matchAll(new RegExp(`(${MONTHS.join('|')}) (\\d{1,2}), (\\d{4})`, 'g'))];
  return found.map((m) => new Date(Date.UTC(+m[3], MONTHS.indexOf(m[1]), +m[2])).toISOString().slice(0, 10))
    .sort().pop() || null;
}

/** Runs fn over items a few at a time, keeping their order. */
async function each(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** Each of ours whose source changed after we took it; those the source gives no date for are listed apart. */
async function datedItems(taken, latestOf) {
  const keys = Object.keys(taken);
  const latest = await each(keys, async (k) => {
    try { return await latestOf(k); } catch (e) { return e instanceof Missing ? { undated: true } : { error: e.message }; }
  });
  const updates = [], errors = [], undated = [];
  keys.forEach((k, i) => {
    const l = latest[i];
    if (l && l.undated) undated.push(k);
    else if (l && l.error) errors.push(`${k}: ${l.error}`);
    else if (l && l > taken[k]) updates.push({ item: k, have: taken[k], latest: l });
  });
  return { updates, errors, undated, checked: keys.length };
}

// --- one check a kind of source ---

const CHECKS = {
  async 'tanzil-text'(s) {
    const latest = latestDate(await text(s.check.url));
    return { updates: latest && latest > s.have.lastUpdate ? [{ item: 'Quran text', have: s.have.lastUpdate, latest }] : [], latest };
  },

  async 'tanzil-translations'(s) {
    return datedItems(s.have.taken, async (k) => latestDate(await text(`https://tanzil.net/trans/log/${k}`)));
  },

  async quranenc(s) {
    const r = await datedItems(s.have.taken, async (k) =>
      day((await get(`https://quranenc.com/downloads/sqlite/${k}.sqlite`, 'HEAD')).headers.get('last-modified')));
    // The translations QuranEnc lists, as tools/fetch_quranenc.py finds them, without the tafsirs
    const listed = [...new Set(((await text(s.check.url)).match(/\/en\/browse\/([a-z0-9_]+)/g) || []).map((m) => m.slice(11)))]
      .filter((k) => !/mokhtasar|saadi|moyassar|^arabic_/.test(k));
    r.news = listed.filter((k) => !(k in s.have.taken)).map((k) => ({ item: k, detail: `https://quranenc.com/en/browse/${k}/1` }));
    return r;
  },

  async github(s) {
    const c = s.check;
    const q = new URLSearchParams({ per_page: '1', ...(c.branch ? { sha: c.branch } : {}), ...(c.path ? { path: c.path } : {}) });
    const [last] = await json(`https://api.github.com/repos/${c.repo}/commits?${q}`);
    const latest = last ? day(last.commit.committer.date) : null;
    return {
      latest,
      updates: latest && latest > s.have.taken
        ? [{ item: c.path || c.repo, have: s.have.taken, latest, detail: last.commit.message.split('\n')[0] }] : [],
    };
  },

  async npm(s) {
    const latest = (await json(`https://registry.npmjs.org/${s.check.package}`))['dist-tags'].latest;
    return { latest, updates: latest !== s.have.version ? [{ item: s.check.package, have: s.have.version, latest }] : [] };
  },

  async 'last-modified'(s) {
    const latest = day((await get(s.check.url, 'HEAD')).headers.get('last-modified'));
    return { latest, updates: latest && latest > s.have.taken ? [{ item: s.name, have: s.have.taken, latest }] : [] };
  },

  async 'quran-com'(s) {
    const api = 'https://api.quran.com/api/v4/resources/';
    const ids = (list) => list.map((x) => x.id).sort((a, b) => a - b);
    const [tr, ta, re] = await Promise.all([json(api + 'translations'), json(api + 'tafsirs'), json(api + 'chapter_reciters')]);
    const fresh = (list, have, kind, name) => list.filter((x) => !have.includes(x.id))
      .map((x) => ({ item: `${kind}: ${name(x)}`, detail: `id ${x.id}` }));
    return {
      updates: [],
      seen: { translations: ids(tr.translations), tafsirs: ids(ta.tafsirs), reciters: ids(re.reciters) },
      news: [
        ...fresh(tr.translations, s.have.translations, 'translation', (x) => `${x.name} (${x.language_name})`),
        ...fresh(ta.tafsirs, s.have.tafsirs, 'tafsir', (x) => `${x.name} (${x.language_name})`),
        ...fresh(re.reciters, s.have.reciters, 'reciter with timings', (x) => x.name),
      ],
    };
  },

  async none() { return { updates: [] }; },
};

/** What we have of a source, in a few words: its version, its last update, or when we took it. */
function ours(have) {
  if (have.version) return `version ${have.version}`;
  if (have.lastUpdate) return `as of ${have.lastUpdate}`;
  if (typeof have.taken === 'string') return `taken ${have.taken}`;
  if (have.taken) {
    const dates = Object.values(have.taken).sort();
    const span = dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`;
    return `${dates.length} items, taken ${span}`;
  }
  return '—';
}

/** Where a person can look at the source themselves. */
function sourceUrl(s) {
  const c = s.check;
  if (c.kind === 'github') return `https://github.com/${c.repo}/tree/${c.branch || 'HEAD'}/${c.path || ''}`;
  if (c.kind === 'npm') return `https://www.npmjs.com/package/${c.package}`;
  if (c.kind === 'quran-com') return 'https://api-docs.quran.foundation/';
  return c.url || null;
}

/** What a source has now, in a few words, from its check. */
function now(r, kind) {
  if (kind === 'none') return '—';
  const parts = [];
  if (r.updates && r.updates.length > 1) parts.push(`${r.updates.length} updated`);
  if (r.news && r.news.length) parts.push(`${r.news.length} new`);
  if (r.undated && r.undated.length) parts.push(`${r.undated.length} undated`);
  if (parts.length) return parts.join(', ');
  if (r.latest) return /^\d{4}-/.test(r.latest) ? `changed ${r.latest}` : `version ${r.latest}`;
  return 'same as ours';
}

/** What sources.json says of a source, before anyone asks it anything. */
function entry(s) {
  return { id: s.id, name: s.name, take: s.take, note: s.note, ours: ours(s.have),
    from: s.have.from, verified: s.have.verified };
}

/** Every source as sources.json records it, unchecked. */
function list(sources) {
  return sources.sources.map(entry);
}

/** Every source checked: one entry each, with its updates, what is new, and errors, in sources.json's order. */
async function check(sources) {
  const report = await Promise.all(sources.sources.map(async (s) => {
    const base = entry(s);
    try {
      const r = await CHECKS[s.check.kind](s);
      const updates = r.updates || [], news = r.news || [], errors = r.errors || [], undated = r.undated || [];
      // What there is to take comes first; an error stays listed beside it
      const status = updates.length ? 'update' : news.length ? 'new' : errors.length ? 'error'
        : s.check.kind === 'none' ? 'unchecked' : 'current';
      return { ...base, status, updates, news, errors, undated, latest: r.latest, now: now(r, s.check.kind),
        url: sourceUrl(s), checked: r.checked, seen: r.seen };
    } catch (e) {
      return { ...base, status: 'error', updates: [], news: [], errors: [e.message], undated: [] };
    }
  }));
  return { checked: new Date().toISOString(), sources: report };
}

/** sources.json with one source marked as taken now, from its entry in a fresh report: what it has is ours. */
function took(sources, id, entry) {
  const s = sources.sources.find((x) => x.id === id);
  if (!s) throw new Error(`no source "${id}" in sources.json`);
  const today = new Date().toISOString().slice(0, 10);
  if ('version' in s.have) s.have.version = entry.latest;
  if ('lastUpdate' in s.have) s.have.lastUpdate = entry.latest;
  if (typeof s.have.taken === 'string') s.have.taken = today;
  // A source of many items: those updated, and those fetched for the first time, are taken today
  if (s.have.taken && typeof s.have.taken === 'object') {
    for (const x of [...entry.updates, ...entry.news]) s.have.taken[x.item] = today;
  }
  if (entry.seen) Object.assign(s.have, entry.seen);
  return sources;
}

module.exports = { check, list, took };
