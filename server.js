const express = require('express');
const compression = require('compression');
const fs = require('fs');
const path = require('path');
const { exec, execFile } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

/* The mushaf data is glyph codes that compress about tenfold, so this
   is worth far more than it costs. The font files are woff2 and already
   compressed — squeezing them again only burns CPU. */
app.use(compression({
    filter: (req, res) => !/\.woff2?$/i.test(req.path) && compression.filter(req, res),
}));

/* The same Content-Security-Policy nginx serves in production, read out of
   deploy/security-headers.conf rather than written twice.
   
   Development used to send no policy at all, which meant the one class of bug
   the policy exists to catch was invisible until deploy: an inline script that
   works perfectly here is silently dropped in production, and whatever it was
   setting is simply never set. That is exactly how the audio base came to be
   undefined on the live site while every local test passed. */
const csp = (() => {
    try {
        const conf = fs.readFileSync(
            path.join(__dirname, 'deploy', 'security-headers.conf'), 'utf8');
        const m = /add_header\s+Content-Security-Policy\s+"([^"]+)"/.exec(conf);
        return m ? m[1] : null;
    } catch (e) { return null; }
})();

if (csp) {
    app.use((req, res, next) => {
        res.setHeader('Content-Security-Policy', csp);
        next();
    });
} else {
    console.warn('no Content-Security-Policy found in deploy/security-headers.conf');
}

/* nginx puts /admin/ behind a password in production (DEPLOY.md section 6d).
   Here it asks only when ADMIN_PASSWORD is set, so a dev session is not a
   login — set it to see what the live page does. */
app.use('/admin', (req, res, next) => {
    const pass = process.env.ADMIN_PASSWORD;
    if (!pass) return next();
    const want = `${process.env.ADMIN_USER || 'admin'}:${pass}`;
    const sent = Buffer.from(
        (req.headers.authorization || '').replace(/^Basic /i, ''), 'base64').toString();
    if (sent === want) return next();
    res.set('WWW-Authenticate', 'Basic realm="Admin"').status(401).end('Unauthorized');
});

/* The data check, as nginx passes it in production (deploy/admin-location.conf): to the MCP service's
   /updates, which `node mcp/src/server.js` serves on 127.0.0.1:8788 */
app.get('/admin/data/report.json', async (req, res) => {
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    try {
        const r = await fetch(`http://127.0.0.1:${process.env.MCP_PORT || 8788}/updates${query}`);
        res.status(r.status).set('Cache-Control', 'no-store').type('json').send(await r.text());
    } catch (e) {
        res.status(502).json({ error: 'the MCP service is not running (node mcp/src/server.js)' });
    }
});

/* The data page's folder buttons: open a Quran_Data folder in the file manager. Local only, since production has no
   Node server; asked from this machine only, and only for a folder inside Quran_Data. */
const QURAN_DATA = path.resolve(__dirname, '..', 'Quran_Data');
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

app.get('/admin/data/open', (req, res) => res.status(isLocal(req) && fs.existsSync(QURAN_DATA) ? 204 : 404).end());
app.post('/admin/data/open', (req, res) => {
    if (!isLocal(req)) return res.status(404).end();
    // A path with a placeholder (<id>, *) opens the folder above it
    const parts = String(req.query.path || '').split('/').filter(Boolean);
    const cut = parts.findIndex((p) => /[<*]/.test(p));
    const target = path.resolve(QURAN_DATA, ...(cut < 0 ? parts : parts.slice(0, cut)));
    if (!target.startsWith(QURAN_DATA + path.sep) || !fs.existsSync(target)) return res.status(404).end();
    const file = fs.statSync(target).isFile();
    if (process.platform === 'win32') execFile('explorer.exe', file ? [`/select,${target}`] : [target]);
    else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [file ? path.dirname(target) : target]);
    res.status(204).end();
});

// dotfiles: 'deny' keeps public/data/.env (API credentials) from being served
app.use(express.static(path.join(__dirname, 'public'), {
    dotfiles: 'deny',
    // The page fonts never change once fetched, and there are 1208 of them.
    setHeaders: (res, filePath) => {
        if (/\.woff2?$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
    },
}));

// The layout audit (tests/audit.html) runs against the real app.
app.use('/tests', express.static(path.join(__dirname, 'tests')));

/* In production nginx proxies these to Umami. There is nothing to proxy to
   locally, and a 404 here answers with HTML, which the browser then refuses as
   a script — two console errors on every dev session, in which a real one
   could hide. Answer with a no-op instead: development does not report. */
app.get('/stats.js', (req, res) => {
    res.type('application/javascript')
       .send('/* analytics is served by nginx in production */');
});
app.post('/api/send', (req, res) => res.status(204).end());

/* In production nginx puts the feedback service on this same origin. Locally it
   is its own process on 8787 from `npm run dev` in feedback/, so pass these
   through and the reports page works at the address it has live. */
const toFeedback = (path) => (req, res) => {
    const upstream = require('http').request({
        host: '127.0.0.1', port: 8787, path, method: req.method,
        headers: { host: '127.0.0.1:8787', ...req.headers },
    }, (reply) => {
        res.status(reply.statusCode);
        for (const [name, value] of Object.entries(reply.headers)) res.setHeader(name, value);
        reply.pipe(res);
    });
    upstream.on('error', () => res.status(502).json({ error: 'feedback service not running' }));
    req.pipe(upstream);
};

app.post('/api/feedback', (req, res) => toFeedback('/api/feedback')(req, res));
app.use('/feedback', (req, res) => toFeedback('/feedback' + req.url)(req, res));

// An ayah had a page of its own once; its links go on to the mushaf, opened at it
app.get(/^\/surah\/(\d+)\/(\d+)\/?$/, (req, res) => res.redirect(301, `/surah/${req.params[0]}/ayah/${req.params[1]}`));

// The mushaf opened at an ayah, as nginx serves it: /surah/2/ayah/255 is surah 2's reader
app.get(/^\/surah\/(\d+)\/ayah\/\d+\/?$/, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'surah', req.params[0], 'index.html'));
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Quran app running on ${url}`);
    // The verification scripts start the server themselves and must not have
    // a browser window opened at them.
    if (process.env.NO_OPEN) return;
    const cmd = process.platform === 'win32' ? `start ${url}`
              : process.platform === 'darwin' ? `open ${url}`
              : `xdg-open ${url}`;
    exec(cmd);
});
