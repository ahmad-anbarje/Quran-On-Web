/**
 * The reader when something goes wrong: a file that fails once, a browser that
 * keeps nothing, a finger too many, a connection gone.
 *
 * Each check opens its own fresh browser against the real server, a few at a time.
 *
 * Run with: npm run test:faults
 * (once, to fetch the browser: npx playwright install chromium; or point
 * CHROME_PATH at a Chrome already installed)
 */
'use strict';

const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const AT_ONCE = 3;

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function serve() {
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), NO_OPEN: '1' }, stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { await fetch(base + '/data/surahs.json'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }
  return { base, stop: () => proc.kill() };
}

// --- what a reader does ---

const reader = (page) => ({
  drawn: () => page.waitForSelector('.mushaf.ready', { state: 'attached' }),
  shown: (n) => page.waitForSelector(`.page-section[data-page="${n}"] .mushaf.ready`, { state: 'attached' }),
  search: (q) => page.evaluate((text) => {
    const box = document.getElementById('surah-search');
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }, q),
  tap: (sel) => page.evaluate((s) => document.querySelector(s).click(), sel),
  at: () => page.evaluate(() => ({
    path: location.pathname, surah: +localStorage.getItem('quran-last-surah'), page: +localStorage.getItem('quran-last-page'),
  })),
  async toPage(n) {
    await this.search(String(n));
    await this.tap('.jump-row');
    await this.shown(n);
    await page.waitForTimeout(700);
  },
});

/** Answer the first request for these with a failure, the rest as they are. */
async function failOnce(page, match, how = (r) => r.abort()) {
  const seen = { n: 0 };
  await page.route(match, (r) => (seen.n++ ? r.continue() : how(r)));
  return seen;
}

/** Fingers on the glass: each step is the list of [x, y] still touching. */
async function touch(page, steps) {
  const cdp = await page.context().newCDPSession(page);
  let was = 0;
  for (const points of steps) {
    const type = points.length > was ? 'touchStart' : points.length < was ? 'touchEnd' : 'touchMove';
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    was = points.length;
    await page.waitForTimeout(16);
  }
}

const slide = (from, to, y = 420) => [...Array(10)].map((_, i) => [[from + (to - from) * i / 9, y]]).concat([[]]);

const CHECKS = [
  ['a page font that failed once is fetched again', DESKTOP, async ({ page, base, r }) => {
    const seen = await failOnce(page, /fonts\/v4\/p50\.woff2/);
    await page.goto(base + '/surah/3/');
    await r.shown(50);
    return `drawn after ${seen.n} requests`;
  }],

  ['ayah search recovers from a failed fetch', DESKTOP, async ({ page, base, r }) => {
    await failOnce(page, /quran-simple\.txt/);
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await r.search('الرحمن');
    await page.waitForTimeout(800);
    await r.search('الرحمن الرحيم');
    await page.waitForSelector('.ayah-hit', { state: 'attached' });
  }],

  ['recitation recovers from a failed list of reciters', DESKTOP, async ({ page, base, r }) => {
    await failOnce(page, /data\/recitations\.json/);
    await page.goto(base + '/surah/2/');
    await r.shown(2);
    await page.waitForTimeout(800);
    await r.tap('.mushaf.ready .m-word[data-a="2:2"]');
    await page.waitForFunction(() => { const m = document.getElementById('r-menu'); return m && !m.hidden; });
  }],

  ['a reciter whose timings failed keeps the old name, and can be asked for again', DESKTOP, async ({ page, base, r }) => {
    const seen = await failOnce(page, /mishari-rashid-al-afasy\.timing\.json/);
    await page.goto(base + '/surah/2/');
    await r.shown(2);
    await page.waitForTimeout(800);
    await r.tap('.mushaf.ready .m-word[data-a="2:2"]');
    await page.waitForSelector('.r-voice-row', { state: 'attached' });
    const name = () => page.textContent('.r-voice-value');
    const before = await name();
    await r.tap('.r-voice-row[data-voice="mishari-rashid-al-afasy"]');
    await page.waitForFunction(() => !document.querySelector('.r-note').hidden);
    assert(await name() === before, `after the failure the player names ${await name()}`);
    await r.tap('.r-voice-row[data-voice="mishari-rashid-al-afasy"]');
    await page.waitForFunction((was) => document.querySelector('.r-voice-value').textContent !== was, before);
    assert(seen.n === 2, `the timings were asked for ${seen.n} time(s)`);
  }],

  ['download links recover from a failed list, and never name no one', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await page.waitForTimeout(800);
    await failOnce(page, /data\/recitations\.json/, (q) => q.fulfill({ status: 503, body: '' }));
    await r.tap('.drawer-tab[data-pane="listen"]');
    await page.waitForTimeout(600);
    assert(!await page.$('.dl-one[href*="undefined"]'), 'links to undefined');
    await r.tap('.drawer-tab[data-pane="listen"]');
    await page.waitForSelector('.dl-one', { state: 'attached' });
  }],

  ['the reader opens where the browser keeps nothing', DESKTOP, async ({ page, base, r }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }));
    await page.goto(base + '/surah/2/');
    await r.drawn();
  }],

  ['the reader opens where storage is full', DESKTOP, async ({ page, base, r }) => {
    await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.goto(base + '/surah/2/');
    await r.drawn();
  }],

  ['the address follows the surah, and a reload keeps the page', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await r.toPage(500);
    const before = await r.at();
    assert(before.path === '/surah/45/', `the address is ${before.path}`);
    await page.reload();
    await r.shown(500);
    const after = await r.at();
    assert(after.surah === 45 && after.page === before.page, `reloaded at ${JSON.stringify(after)}`);
  }],

  ['Back and Forward return to the page being read', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await r.toPage(30);
    await r.tap('#surah-list .surah-item[data-id="3"]');
    await r.shown(50);
    await r.toPage(61);
    await page.goBack();
    await r.shown(30);
    await page.waitForTimeout(300);
    const back = await r.at();
    assert(back.surah === 2 && back.page === 29, `Back opened ${JSON.stringify(back)}`);
    await page.goForward();
    await r.shown(61);
    await page.waitForTimeout(300);
    const on = await r.at();
    assert(on.surah === 3 && on.page === 61, `Forward opened ${JSON.stringify(on)}`);
  }],

  ['an ayah found by search opens its own surah on a shared page', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await r.search('اوفوا بالعقود');
    await page.waitForSelector('.ayah-hit', { state: 'attached' });
    await r.tap('.ayah-hit');
    await r.shown(106);
    const at = await r.at();
    assert(at.surah === 5 && at.path === '/surah/5/', JSON.stringify(at));
  }],

  ['the history lists only what was read', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await r.toPage(30);
    await page.reload();
    await r.shown(30);
    await page.waitForTimeout(500);
    const rows = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('quran-reads')))[0].map((e) => e.p.join('-')));
    assert(rows.join() === '29-30,1-2', `rows: ${rows}`);
    await r.tap('.drawer-tab[data-pane="history"]');
    await page.waitForSelector('.hist-row', { state: 'attached' });
  }],

  ['the player and the meaning window are carried by their bars, never off the screen', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.shown(2);
    await r.tap('#overlay');
    await page.waitForTimeout(800);
    await r.tap('.mushaf.ready .m-word[data-a="2:2"]');
    await page.waitForSelector('#r-menu:not([hidden])');
    await page.evaluate(() => window.Recite.meaning());
    for (const [box, bar] of [['#meaning', '.mn-bar'], ['#r-menu', '.r-menu-bar']]) {
      const at = () => page.$eval(box, (e) => { const q = e.getBoundingClientRect(); return { x: q.left, y: q.top, r: q.right, b: q.bottom }; });
      await page.waitForSelector(`${box}:not([hidden])`);
      await page.waitForTimeout(500);
      const from = await at();
      const grip = await page.evaluate(([b, h]) => {
        const q = document.querySelector(`${b} ${h}`).getBoundingClientRect();
        for (let x = q.left + 4; x < q.right; x += 6) {
          const e = document.elementFromPoint(x, q.top + q.height / 2);
          if (e && e.closest(`${b} ${h}`) && !e.closest('button')) return { x, y: q.top + q.height / 2 };
        }
        return null;
      }, [box, bar]);
      assert(grip, `${box} has nowhere to be held`);
      await page.mouse.move(grip.x, grip.y);
      await page.mouse.down();
      await page.mouse.move(grip.x - 60, grip.y + 30, { steps: 4 });
      const near = await at();
      assert(Math.abs(near.x - from.x) > 20 || Math.abs(near.y - from.y) > 20, `${box} did not move`);
      await page.mouse.move(-500, 2000, { steps: 4 });
      await page.mouse.up();
      const far = await at();
      assert(far.x >= 0 && far.y >= 0 && far.r <= 1440 && far.b <= 900, `${box} left the screen: ${JSON.stringify(far)}`);
    }
  }],

  ['keys leave the browser and the focused button their own', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.shown(2);
    await page.waitForTimeout(800);
    await r.tap('.mushaf.ready .m-word[data-a="2:2"]');
    await page.waitForFunction(() => { const m = document.getElementById('r-menu'); return m && !m.hidden; });
    const key = (k, mod) => page.evaluate(([name, held]) => {
      const e = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    }, [k, mod]);
    const size = () => page.evaluate(() => localStorage.getItem('quran-scale'));
    const was = [await r.at(), await size()];
    assert(!await key('ArrowLeft', { altKey: true }), 'Alt+Left was taken');
    await key('-', { ctrlKey: true });
    assert(JSON.stringify([await r.at(), await size()]) === JSON.stringify(was), 'a browser shortcut moved the reader');
    await page.evaluate(() => {
      window.pressed = 0;
      const b = document.getElementById('btn-theme-corner');
      b.addEventListener('click', () => window.pressed++);
      b.focus();
    });
    await page.keyboard.press('Space');
    assert(await page.evaluate(() => window.pressed) === 1, 'Space did not press the focused button');
    assert(await key('ArrowLeft', {}), 'a plain arrow no longer turns the page');
  }],

  ['phone: two fingers zoom and turn nothing; a zoomed page moves under the finger', PHONE, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await page.waitForTimeout(900);
    const was = (await r.at()).page;
    const spread = [...Array(10)].map((_, i) => [[180 - 14 * i, 420], [210 + 14 * i, 420]]);
    await touch(page, [[[180, 420]], ...spread, [[54, 420]], []]);
    await page.waitForTimeout(900);
    const view = () => page.evaluate(() => ({ scale: visualViewport.scale, left: visualViewport.offsetLeft }));
    const zoomed = await view();
    assert(zoomed.scale > 1.5, `not zoomed: ${zoomed.scale}`);
    assert((await r.at()).page === was, `the pinch turned to page ${(await r.at()).page}`);
    await touch(page, slide(200, 320));
    await page.waitForTimeout(600);
    assert((await r.at()).page === was, 'a drag on the zoomed page turned it');
    assert(Math.abs((await view()).left - zoomed.left) > 5, 'the zoomed page does not move under the finger');
  }],

  ['phone: a swipe turns one page, and crosses to the next surah at its first', PHONE, async ({ page, base, r }) => {
    await page.goto(base + '/surah/2/');
    await r.drawn();
    await page.waitForTimeout(900);
    await touch(page, slide(60, 330));
    await page.waitForTimeout(900);
    assert((await r.at()).page === 3, `one swipe led to page ${(await r.at()).page}`);
    await r.toPage(49);
    await touch(page, slide(60, 330));
    await page.waitForTimeout(1200);
    const at = await r.at();
    assert(at.surah === 3 && at.page === 50 && at.path === '/surah/3/', JSON.stringify(at));
    const rows = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('quran-reads')))[0].map((e) => e.p.join()));
    assert(rows.join(' ') === '50 49 3 2', `history: ${rows.join(' ')}`);
  }],

  ['switching offline reading off stops the saving', DESKTOP, async ({ page, base, r }) => {
    await page.goto(base + '/surah/112/');
    await r.drawn();
    page.on('dialog', (d) => d.accept());
    await r.tap('#btn-offline');
    await page.waitForFunction(() => /[1-9١-٩][0-9٠-٩]?[%٪]/.test(document.getElementById('v-offline').textContent), null, { timeout: 20000 });
    // Heard by the worker itself: how far it goes after being told to clear
    const after = await page.evaluate(() => new Promise((done) => {
      const sw = navigator.serviceWorker.controller;
      const ch = new MessageChannel();
      let last = 0;
      ch.port1.onmessage = (e) => { last = e.data.done || last; };
      sw.postMessage({ type: 'cache-pages', pages: [...Array(604)].map((_, i) => i + 1), version: 'tj' }, [ch.port2]);
      setTimeout(() => {
        sw.postMessage({ type: 'clear' });
        const then = last;
        setTimeout(() => done([then, last]), 1500);
      }, 400);
    }));
    assert(after[1] < 604 && after[1] - after[0] <= 10, `went on from ${after[0]} to ${after[1]}`);
    return `stopped at ${after[1]} of 604`;
  }],

  // Its own server, stopped for good: offline emulation does not reach a service worker's fetches
  ['once it says saved, a surah never opened opens with no connection', PHONE, async ({ page, r }) => {
    const own = await serve();
    try {
      await page.goto(own.base + '/surah/112/');
      await r.drawn();
      page.on('dialog', (d) => d.accept());
      await r.tap('#btn-offline');
      await page.waitForFunction(() => /محفوظ/.test(document.getElementById('v-offline').textContent), null, { timeout: 60000 });
      own.stop();
      await page.waitForTimeout(500);
      await page.goto(own.base + '/surah/36/', { waitUntil: 'commit' });
      await r.shown(440);
      const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family); });
      assert(!fonts.length, `fonts missing: ${fonts}`);
    } finally { own.stop(); }
  }],
];

async function main() {
  const only = process.argv[2];
  const server = await serve();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const todo = CHECKS.filter(([name]) => !only || name.includes(only));
  const results = [];

  async function worker() {
    while (todo.length) {
      const [name, shape, run] = todo.shift();
      const ctx = await browser.newContext(shape);
      const page = await ctx.newPage();
      page.setDefaultTimeout(12000);
      // Counted nowhere: these are not visits
      await page.route(/\/stats\.js/, (q) => q.abort());
      try { results.push({ ok: true, name, detail: await run({ page, base: server.base, r: reader(page) }) }); }
      catch (err) { results.push({ ok: false, name, detail: err.message.split('\n')[0] }); }
      await ctx.close();
    }
  }
  await Promise.all([...Array(AT_ONCE)].map(worker));

  await browser.close();
  server.stop();
  for (const x of results) console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.detail ? ` (${x.detail})` : ''}`);
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
