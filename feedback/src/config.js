const fs = require('fs');
const path = require('path');

// systemd's StateDirectory gives the data folder; locally it sits beside the service
const SERVER_DATA = '/var/lib/readquran-feedback';
const dataDir = process.env.STATE_DIRECTORY
    || (fs.existsSync(SERVER_DATA) ? SERVER_DATA : path.join(__dirname, '..', 'data'));

module.exports = {
    host: process.env.FEEDBACK_HOST || '127.0.0.1',
    port: Number(process.env.FEEDBACK_PORT || 8787),
    dbPath: process.env.FEEDBACK_DB || path.join(dataDir, 'feedback.db'),
    shotsDir: process.env.FEEDBACK_SHOTS || path.join(dataDir, 'shots'),

    // Four screenshots of 350 KB, as base64, and the report around them
    maxBody: '1900kb',
    shots: { keepDays: 90, maxTotal: 300 * 1024 * 1024 },
    // An email for each new report, through the feedback-mail Worker; none when run locally
    mailUrl: process.env.FEEDBACK_MAIL_URL
        ?? (process.argv.includes('--dev') ? null : 'https://readqurantoday.com/feedback-mail'),
    mailPerDay: 20,
    limits: {
        perHour: 5,
        perDay: 20,
        allPerDay: 500,
        // Every AI assistant's reports together, through the MCP server
        mcpPerHour: 10,
        mcpPerDay: 40,
    },
    shown: 300,
    dev: process.argv.includes('--dev') || process.env.FEEDBACK_DEV === '1',
};
