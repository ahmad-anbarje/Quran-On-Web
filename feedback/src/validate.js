const KINDS = ['bug', 'suggestion', 'feature', 'other'];
const SEVERITIES = ['low', 'medium', 'high'];
const SOURCES = ['android', 'web', 'mcp'];   // mcp: sent by an AI assistant, through the MCP server
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const MIN_MESSAGE = 5;
const MOST_SHOTS = 4;
const SHOT_BYTES = 350 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

class Invalid extends Error {}

// Control characters other than line breaks and tabs have no place in a report
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const clean = (value) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();

function text(value, limit, { required = false } = {}) {
    if (value === undefined || value === null || value === '') {
        if (required) throw new Invalid('missing');
        return null;
    }
    if (typeof value !== 'string' || value.length > limit) throw new Invalid('text');
    const out = clean(value);
    if (required && !out) throw new Invalid('missing');
    return out || null;
}

function oneOf(value, allowed) {
    if (value === undefined || value === null) return null;
    if (!allowed.includes(value)) throw new Invalid('choice');
    return value;
}

function number(value, low, high) {
    if (value === undefined || value === null) return null;
    if (!Number.isInteger(value) || value < low || value > high) throw new Invalid('number');
    return value;
}

/** A report as the app sends it, checked field by field; throws Invalid on anything off. */
function parseReport(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Invalid('body');

    const source = body.source;
    if (!SOURCES.includes(source)) throw new Invalid('source');

    const kind = body.kind;
    if (!KINDS.includes(kind)) throw new Invalid('kind');

    // Severity belongs to problems only, and stays optional there
    const severity = body.severity ?? null;
    if (severity !== null && (kind !== 'bug' || !SEVERITIES.includes(severity))) throw new Invalid('severity');

    const message = text(body.message, 4000, { required: true });
    if (message.length < MIN_MESSAGE) throw new Invalid('message');

    const email = text(body.email, 254);
    if (email !== null && !EMAIL.test(email)) throw new Invalid('email');

    const app = body.app ?? {};
    if (typeof app !== 'object' || Array.isArray(app)) throw new Invalid('app');

    return {
        source,
        kind,
        severity,
        message,
        email,
        appVersion: text(app.version, 32),
        android: text(app.android, 32),
        sdk: number(app.sdk, 1, 100),
        device: text(app.device, 100),
        language: text(app.language, 8),
        page: number(app.page, 1, 604),
        theme: oneOf(app.theme, ['light', 'dark', 'system']),
        themeShown: oneOf(app.themeShown, ['light', 'dark']),
        motion: oneOf(app.motion, ['slide', 'turn']),
        reciter: text(app.reciter, 80),
        screen: text(app.screen, 40),
        browser: text(app.browser, 120),
    };
}

/** The screenshots sent with a report, as image bytes; none for an assistant, which has no screen. */
function parseShots(body, isImage) {
    const shots = body && body.shots;
    if (shots === undefined || shots === null) return [];
    if (!Array.isArray(shots) || shots.length > MOST_SHOTS || body.source === 'mcp') throw new Invalid('shots');
    return shots.map((shot) => {
        if (typeof shot !== 'string' || shot.length > Math.ceil(SHOT_BYTES / 3) * 4 || !BASE64.test(shot)) throw new Invalid('shot');
        const bytes = Buffer.from(shot, 'base64');
        if (!isImage(bytes)) throw new Invalid('shot');
        return bytes;
    });
}

module.exports = { parseReport, parseShots, Invalid, KINDS, SEVERITIES, SOURCES };
