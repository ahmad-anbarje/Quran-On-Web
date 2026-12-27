/**
 * The reader in a real browser: does it work, not only does it weigh right.
 *
 * Starts the real server on a spare port, opens it in Chromium the way a
 * reader would, on a wide screen and on a phone, and goes through what a
 * reader does: open a surah, turn pages, open the player and the meaning
 * window, read it in each of the fourteen languages, switch language, read
 * offline. Any script error fails it, and so does an accessibility fault
 * axe rates serious or critical.
 *
 * Run with: npm run test:browser
 * (once, to fetch the browser: npx playwright install chromium; or point
 * CHROME_PATH at a Chrome already installed)
 *
 * The recordings and Cloudflare's country lookup are on other hosts or not
 * there locally, so requests to them are let fail; nothing here waits on them.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const LANGS = ['ar', 'en', 'ur', 'id', 'bn', 'tr', 'fr', 'fa', 'hi', 'ms', 'es', 'ru', 'de', 'zh'];
const RTL = new Set(['ar', 'ur', 'fa']);

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const results = [];
let failed = 0;

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then((detail) => results.push({ ok: true, name, detail: detail || '' }))
    .catch((err) => { failed++; results.push({ ok: false, name, detail: err.message.split('\n')[0] }); });
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/* Errors that are the page's fault: the off-host recordings, Cloudflare's
   lookup and the like failing to load are this machine's network, not it. */
function watch(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

async function main() {
  const port = await freePort();
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), NO_OPEN: '1' }, stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try { await fetch(base + '/data/surahs.json'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }

  /* CHROME_PATH names a browser already on the machine, as CI uses the
     runner's own Chrome; otherwise Playwright's */
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

  /* A fresh visitor, optionally with the site set to a language */
  async function visit(shape, lang, extra = {}) {
    const ctx = await browser.newContext({ ...shape, ...extra });
    // Set once, as a reader's own choice would be, so a reload keeps whatever they change it to
    if (lang) {
      await ctx.addInitScript((l) => {
        try {
          if (!sessionStorage.getItem('seeded')) { localStorage.setItem('quran-lang', l); sessionStorage.setItem('seeded', '1'); }
        } catch (e) { /* none */ }
      }, lang);
    }
    const page = await ctx.newPage();
    return { ctx, page, errors: watch(page) };
  }

  async function open(page, p) {
    await page.goto(base + p, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelectorAll('.m-word').length > 20 || !/^\/surah\//.test(location.pathname), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.evaluate(() => { const o = document.getElementById('overlay'); if (o && getComputedStyle(o).display !== 'none') o.click(); });
  }

  /* The pages being read, and whether each has its font: in two-page mode
     the spread on show, not the neighbours staged behind it, which are built
     when the browser is idle; otherwise those on screen */
  const drawn = (page) => page.evaluate(() => [...document.querySelectorAll(
    document.querySelector('.page-section.in-spread') ? '.page-section.in-spread' : '.page-section')]
    .filter((s) => { const r = s.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; })
    .map((s) => ({ page: +s.dataset.page, font: !!(s.querySelector('.mushaf') || {}).style?.fontFamily, words: s.querySelectorAll('.m-word').length })));

  /* Open the player on a word: a click with a mouse, a long press with a finger */
  async function pressWord(page, touch) {
    const w = page.locator('.m-word[data-a="2:2"][data-w="1"]').first();
    if (!touch) return w.click();
    const b = await w.boundingBox();
    const at = { bubbles: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, pointerType: 'touch', isPrimary: true, pointerId: 1 };
    await w.dispatchEvent('pointerdown', at);
    await page.waitForTimeout(650);
    await w.dispatchEvent('pointerup', at);
  }

  try {
    for (const [label, shape] of [['wide screen', DESKTOP], ['phone', PHONE]]) {
      await check(`${label}: the index and a surah open, and pages turn, with no errors`, async () => {
        const { ctx, page, errors } = await visit(shape, 'en');
        await page.goto(base + '/', { waitUntil: 'networkidle' });
        const surahs = await page.$$eval('#surah-list a', (a) => a.length);
        assert(surahs === 114, `the index lists ${surahs} surahs`);
        await open(page, '/surah/2/');
        let seen = await drawn(page);
        assert(seen.length && seen.every((s) => s.font && s.words > 20), `pages not drawn: ${JSON.stringify(seen)}`);
        if (shape === DESKTOP) {
          const first = seen[0].page;
          for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(450); }
          seen = await drawn(page);
          assert(seen[0].page > first && seen.every((s) => s.font && s.words > 20), `after turning: ${JSON.stringify(seen)}`);
        }
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
        return `page${seen.length > 1 ? 's' : ''} ${seen.map((s) => s.page).join(', ')} drawn`;
      });

      await check(`${label}: the player and the meaning window`, async () => {
        const { ctx, page, errors } = await visit(shape, 'en');
        await open(page, '/surah/2/');
        await pressWord(page, shape === PHONE);
        await page.waitForTimeout(600);
        assert(await page.evaluate(() => !document.getElementById('r-menu').hidden), 'the player did not open on a word');
        // On a phone it is in the top bar, as the app keeps the player to its own seven
        await page.click(shape === PHONE ? '#btn-bar-meaning' : '#r-menu .r-acts [data-act="meaning"]');
        await page.waitForFunction(() => { const t = document.querySelector('#meaning .mn-text'); return t && t.textContent.length > 20 && !/Loading/.test(t.textContent); }, null, { timeout: 10000 });
        const first = await page.$eval('#meaning .mn-text', (t) => t.textContent);
        await page.click('#meaning .mn-tab:not(.on)');
        await page.waitForTimeout(500);
        const other = await page.$eval('#meaning .mn-text', (t) => t.textContent);
        assert(other && other !== first, 'the other tab shows nothing new');
        const box = await page.$eval('#meaning', (m) => { const r = m.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
        assert(box[0] >= 0 && box[1] <= box[2] + 1, `the window runs off the screen: ${box}`);
        await page.click('#meaning .mn-close');
        assert(await page.evaluate(() => document.getElementById('meaning').hidden), 'the window did not close');
        assert(!errors.length, errors.join(' | '));
        await ctx.close();
        return 'opens on a word, both tabs read, stays on screen, closes';
      });
    }

    await check('phone: a link to an ayah opens on its page, not on the index', async () => {
      const { ctx, page, errors } = await visit(PHONE, 'ar');
      await page.goto(base + '/surah/39/ayah/73/', { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.querySelectorAll('.m-word').length > 20, null, { timeout: 30000 });
      await page.waitForTimeout(500);
      assert(await page.evaluate(() => document.getElementById('sidebar').classList.contains('hidden')), 'the index covers the page');
      const word = await page.locator('.m-word[data-a="39:73"]').first().boundingBox();
      assert(word && word.y >= 0 && word.y < PHONE.viewport.height, `the ayah is not on the screen: ${JSON.stringify(word)}`);
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return 'the ayah is on the screen';
    });

    /* Fonts for every page flipped past were fetched at once, and the pages
       stopped on came in last: half a minute of blank sheets on a modest line */
    await check('clicking fast on a slow connection: the pages stopped on draw soon after', async () => {
      const { ctx, page, errors } = await visit(DESKTOP, 'en');
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 250, downloadThroughput: 400 * 1024, uploadThroughput: 100 * 1024 });
      await open(page, '/surah/2/');
      for (let i = 0; i < 20; i++) { await page.click('#btn-page-next', { timeout: 2000 }).catch(() => {}); await page.waitForTimeout(80); }
      const t0 = Date.now();
      let seen = [];
      while (Date.now() - t0 < 10000) {
        seen = await drawn(page);
        if (seen.length && seen.every((x) => x.font)) break;
        await page.waitForTimeout(200);
      }
      assert(seen.length && seen.every((x) => x.font), `still blank 10 s after the last click: ${JSON.stringify(seen)}`);
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return `20 clicks at 3 Mbit/s, pages ${seen.map((x) => x.page).join(', ')} drawn ${((Date.now() - t0) / 1000).toFixed(1)} s after`;
    });

    /* What app.js and listen.js do through $, one of each kind: a delegated
       click, a form, a request and its failure, typed data-*, toggled classes */
    await check('search, saved pages, settings, downloads, feedback and Use with AI', async () => {
      const { ctx, page, errors } = await visit(DESKTOP, 'en', { permissions: ['clipboard-read', 'clipboard-write'] });
      let posted = 0;
      await page.route('**/api/feedback', (r) => r.fulfill(++posted === 1
        ? { status: 201, contentType: 'application/json', body: '{"ok":true}' }
        : { status: 429, body: 'slow down' }));
      await open(page, '/surah/2/');
      const click = (sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
      const says = (sel) => page.$eval(sel, (e) => e.textContent.trim());
      const done = [];

      // Search: an Arabic word finds ayahs; a hit turns to its page
      await page.evaluate(() => { const i = document.getElementById('surah-search'); i.value = 'الرحمن'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForFunction(() => document.querySelectorAll('#search-results .ayah-hit').length > 0, null, { timeout: 10000 });
      const hit = await page.$eval('#search-results .ayah-hit', (h) => +h.dataset.page);
      await click('#search-results .ayah-hit');
      await page.waitForTimeout(800);
      const at = await drawn(page);
      assert(at.some((s) => s.page === hit), `the hit is on page ${hit}, the reader shows ${at.map((s) => s.page)}`);
      done.push('search');

      // Saved pages: the ribbon saves, the list shows it, delete takes it off without opening it
      await click('.page-section.in-spread .page-ribbon, .page-section .page-ribbon');
      await click('#btn-bookmarks');
      assert(await page.$$eval('#bookmarks-list .bookmark-card', (c) => c.length) === 1, 'the saved page is not listed');
      await click('#bookmarks-list .bookmark-delete');
      assert(await page.$$eval('#bookmarks-list .empty-state', (c) => c.length) === 1, 'deleting left the page listed');
      assert(await page.evaluate(() => !document.getElementById('bookmarks-panel').hidden), 'delete also opened the page');
      await click('#btn-bookmarks');
      done.push('saved pages');

      // Settings: the theme and the reading mode
      const dark = await page.evaluate(() => document.body.classList.contains('dark-mode'));
      await click('#btn-theme-corner');
      assert(await page.evaluate(() => document.body.classList.contains('dark-mode')) !== dark, 'the theme did not change');
      await click('#btn-theme-corner');
      const mode = await page.evaluate(() => document.body.dataset.mode);
      await click('#btn-mode-corner');
      await page.waitForTimeout(500);
      assert(await page.evaluate(() => document.body.dataset.mode) !== mode, 'the reading mode did not change');
      await click('#btn-mode-corner');
      await page.waitForTimeout(500);
      done.push('settings');

      // Downloads: 114 surahs listed, ticking them all enables the button
      await click('.drawer-tab[data-pane="listen"]');
      await page.waitForFunction(() => document.querySelectorAll('#dl-list .dl-pick').length === 114, null, { timeout: 10000 });
      assert(await page.$eval('#btn-dl-selected', (b) => b.disabled), 'the download button is on with nothing ticked');
      await click('#dl-all');
      assert(await page.$eval('#btn-dl-selected', (b) => !b.disabled), 'ticking all left the download button off');
      done.push('downloads');

      // Feedback: too short is refused here; sent; then the server's "too many"
      await click('#btn-feedback');
      const send = async (text) => {
        await page.fill('#fb-message', text);
        await click('#fb-send');
        await page.waitForTimeout(600);
        return says('#fb-status');
      };
      const short = await send('hi');
      assert(short && posted === 0, `a two-letter message: "${short}", ${posted} sent`);
      const sent = await send('The page turned twice on one tap.');
      assert(/sent/i.test(sent) && posted === 1 && !(await page.inputValue('#fb-message')), `sending: "${sent}"`);
      const busy = await send('And once more, a second report.');
      assert(/too many/i.test(busy), `the server's 429: "${busy}"`);
      done.push('feedback');

      // Use with AI: the panel, its address, and the address copied
      await click('#btn-ai');
      assert(await page.evaluate(() => !document.getElementById('ai-panel').hidden), 'the AI panel did not open');
      assert(await page.inputValue('#ai-url') === 'https://readqurantoday.com/mcp', 'the server address is wrong');
      await click('#btn-ai-copy');
      await page.waitForTimeout(300);
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert(copied === 'https://readqurantoday.com/mcp', `copied "${copied}"`);
      assert(/Copied/.test(await says('#btn-ai-copy')), 'the button does not say it copied');
      await click('#btn-close-ai');
      assert(await page.evaluate(() => document.getElementById('ai-panel').hidden), 'the AI panel did not close');
      done.push('Use with AI');

      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return done.join(', ');
    });

    await check('all fourteen languages: no errors, direction, translated settings', async () => {
      const wrong = [];
      for (const lang of LANGS) {
        const { ctx, page, errors } = await visit(DESKTOP, lang);
        await open(page, '/surah/36/');
        const st = await page.evaluate(() => ({
          lang: document.documentElement.lang, dir: document.documentElement.dir,
          settings: (document.querySelector('.drawer-tab[data-pane="settings"] .lang-en') || {}).textContent || '',
        }));
        if (st.lang !== lang) wrong.push(`${lang}: html lang is ${st.lang}`);
        if (st.dir !== (RTL.has(lang) ? 'rtl' : 'ltr')) wrong.push(`${lang}: dir is ${st.dir}`);
        if (!['ar', 'en'].includes(lang) && st.settings.trim() === 'Settings') wrong.push(`${lang}: "Settings" left in English`);
        if (errors.length) wrong.push(`${lang}: ${errors[0]}`);
        await ctx.close();
      }
      assert(!wrong.length, wrong.join(' | '));
      return `${LANGS.length} languages, ${[...RTL].join(', ')} right to left`;
    });

    await check('the language is switched from its menu, and kept', async () => {
      const { ctx, page, errors } = await visit(DESKTOP, 'en');
      await page.goto(base + '/', { waitUntil: 'networkidle' });
      // Where the corner has the language, Settings does not; the index is closed to reach it
      await page.evaluate(() => { const o = document.getElementById('overlay'); if (o && getComputedStyle(o).display !== 'none') o.click(); });
      await page.click('#btn-lang-corner');
      await page.click('#lang-list [data-code="fr"]');
      await page.waitForFunction(() => document.documentElement.lang === 'fr', null, { timeout: 5000 });
      await page.reload({ waitUntil: 'networkidle' });
      const lang = await page.evaluate(() => document.documentElement.lang);
      assert(lang === 'fr', `after a reload the site is in ${lang}`);
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return 'English to French, still French after a reload';
    });

    await check('with offline reading on, a surah opens with no connection', async () => {
      const { ctx, page } = await visit(DESKTOP, 'en');
      await page.goto(base + '/', { waitUntil: 'networkidle' });
      await page.evaluate(() => document.querySelector('.drawer-tab[data-pane="settings"]').click());
      // The switch asks before saving 47 MB; the reader says yes
      let asked = '';
      page.once('dialog', (d) => { asked = d.message(); d.accept(); });
      await page.click('#btn-offline');
      if (!/47/.test(asked)) throw new Error('turning offline reading on did not ask first');
      await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 20000 });
      await open(page, '/surah/1/');
      await ctx.setOffline(true);
      await page.goto(base + '/surah/1/');
      await page.waitForFunction(() => document.querySelectorAll('.m-word').length > 20, null, { timeout: 15000 });
      await ctx.close();
      return 'Al-Fatihah drawn with the network off';
    });

    await check('accessibility: nothing serious or critical', async () => {
      const found = [];
      for (const [label, shape, scheme] of [['wide, light', DESKTOP, 'light'], ['phone, dark', PHONE, 'dark']]) {
        const { ctx, page } = await visit(shape, 'en', { colorScheme: scheme, bypassCSP: true });
        for (const p of ['/', '/surah/2/', '/juz/30/', '/surah/1/text/', '/privacy/']) {
          await page.goto(base + p, { waitUntil: 'networkidle' });
          await page.waitForTimeout(700);
          await page.addScriptTag({ content: AXE });
          const v = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
            .filter((x) => x.impact === 'serious' || x.impact === 'critical')
            .map((x) => `${x.id} (${x.nodes.length})`));
          v.forEach((x) => found.push(`${label} ${p}: ${x}`));
        }
        await ctx.close();
      }
      assert(!found.length, found.join(' | '));
      return 'five pages, light and dark, wide and phone';
    });

    await check('Tajweed colours: turned on from Settings, the pages draw from the colour fonts, light and dark', async () => {
      const { ctx, page, errors } = await visit(DESKTOP, 'en', { colorScheme: 'dark' });
      const fonts = [];
      page.on('request', (r) => { const m = /\/fonts\/(tj|v4)\/p\d+\.woff2/.exec(r.url()); if (m) fonts.push(m[1]); });
      await open(page, '/surah/112/');
      // In place, as the app switches: no reload, the open pages drawn again in the other edition
      await page.evaluate(() => { window.__still = 1; document.getElementById('btn-tajweed').click(); });
      await page.waitForFunction(() => document.body.classList.contains('tajweed-on') &&
        [...document.querySelectorAll('.mushaf.ready')].some((m) => /QCF-tj-/.test(m.style.fontFamily)), null, { timeout: 30000 });
      assert(await page.evaluate(() => window.__still === 1), 'the page was reloaded to switch');
      const st = await page.evaluate(() => ({
        value: document.getElementById('v-tajweed').textContent,
        family: [...document.querySelectorAll('.mushaf.ready')].map((m) => m.style.fontFamily).find(Boolean) || '',
        palette: getComputedStyle(document.querySelector('.mushaf')).fontPalette,
      }));
      assert(st.value === 'On' && /QCF-tj-/.test(st.family), `after turning it on: ${JSON.stringify(st)}`);
      assert(fonts.includes('tj'), 'no Tajweed page font was fetched');
      assert(st.palette === '--tj-dark', `dark pages use palette ${st.palette}`);
      await page.evaluate(() => document.getElementById('btn-tajweed').click());
      await page.waitForFunction(() => !document.body.classList.contains('tajweed-on'), null, { timeout: 30000 });
      assert(await page.evaluate(() => document.getElementById('v-tajweed').textContent) === 'Off', 'it did not turn off again');
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return 'on and off from Settings in place, drawn from /fonts/tj/, the dark palette on dark pages';
    });

    await check('an ayah link opens the reader at it, the old address too', async () => {
      const { ctx, page, errors } = await visit(DESKTOP, 'en');
      for (const url of ['/surah/2/ayah/255', '/surah/2/255/']) {
        await open(page, url);
        const seen = await drawn(page);
        assert(seen.some((x) => x.page === 42), `${url} opened at ${JSON.stringify(seen.map((x) => x.page))}, not page 42`);
      }
      assert(!errors.length, errors.join(' | '));
      await ctx.close();
      return '2:255 opens the mushaf at page 42';
    });

    await check('a surah page carries its text for search engines', async () => {
      const html = await (await fetch(base + '/surah/36/')).text();
      assert((html.match(/<h1[\s>]/g) || []).length === 1, 'not exactly one h1');
      assert(html.includes('<link rel="canonical" href="https://readqurantoday.com/surah/36/"'), 'canonical does not name the page');
      assert(html.includes('hreflang="en" href="https://readqurantoday.com/en/surah/36/"'), 'its English twin is not named');
      return 'one h1, its canonical, its English twin';
    });

    await check('an English address opens the reader in English and stays there', async () => {
      const html = await (await fetch(base + '/en/surah/36/')).text();
      assert((html.match(/<h1[\s>]/g) || []).length === 1, 'not exactly one h1');
      assert(html.includes('<link rel="canonical" href="https://readqurantoday.com/en/surah/36/"'), 'canonical does not name the page');
      assert(html.includes('hreflang="ar" href="https://readqurantoday.com/surah/36/"'), 'its Arabic twin is not named');
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await open(page, '/en/surah/36/');
      const lang = () => page.evaluate(() => `${document.documentElement.lang} ${location.pathname}`);
      assert(await lang() === 'en /en/surah/36/', await lang());
      assert((await drawn(page)).some((x) => x.page === 440), 'not opened at Ya-Sin');
      await page.evaluate(() => window.I18n.set('tr'));
      assert(await lang() === 'tr /tr/surah/36/', `after Turkish was picked: ${await lang()}`);
      await page.evaluate(() => window.I18n.set('ar'));
      assert(await lang() === 'ar /surah/36/', `after Arabic was picked: ${await lang()}`);
      await ctx.close();
      return '/en/surah/36/ in English; Turkish goes to /tr/surah/36/, Arabic to /surah/36/';
    });

    await check('every language opens at its own address, in its own words', async () => {
      const own = LANGS.filter((code) => code !== 'ar');
      await Promise.all(own.map(async (code) => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await open(page, `/${code}/surah/18/`);
        const seen = await page.evaluate(() => ({
          at: `${document.documentElement.lang} ${location.pathname}`, rtl: document.documentElement.dir === 'rtl',
          h1: document.querySelectorAll('h1').length, says: window.T('', 'Settings'),
        }));
        assert(seen.at === `${code} /${code}/surah/18/`, `${code}: ${seen.at}`);
        assert(seen.rtl === RTL.has(code), `${code}: wrong direction`);
        assert(seen.h1 === 1, `${code}: ${seen.h1} h1`);
        assert(code === 'en' || seen.says !== 'Settings', `${code}: the interface is in English`);
        assert(!errors.length, `${code}: ${errors[0]}`);
        await ctx.close();
      }));
      return own.join(', ');
    });
  } finally {
    await browser.close();
    server.kill();
  }

  console.log('\nIn the browser\n');
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    if (r.detail) console.log(`        ${r.detail}`);
  }
  console.log(`\n${results.length - failed}/${results.length} checks passed.\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error('\nERROR:', err.message); process.exit(1); });
