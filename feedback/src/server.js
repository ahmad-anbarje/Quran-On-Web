const config = require('./config');
const { openStore } = require('./store');
const { openShots } = require('./shots');
const { notifier } = require('./notify');
const { createApp } = require('./app');

const store = openStore(config.dbPath);
const shots = openShots(config.shotsDir, config.shots);
const app = createApp(store, shots, { ...config, notify: notifier(config.mailUrl, config.mailPerDay) });

shots.expire();
setInterval(() => shots.expire(), 6 * 3600_000).unref();

const server = app.listen(config.port, config.host, () => {
    console.log(`feedback listening on ${config.host}:${config.port}, data in ${config.dbPath}`);
});

// Slow or stuck clients should not hold connections open
server.requestTimeout = 10_000;
server.headersTimeout = 10_000;

function shutdown() {
    server.close(() => {
        store.close();
        process.exit(0);
    });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
