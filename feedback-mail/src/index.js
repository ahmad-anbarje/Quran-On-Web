/**
 * Email for each new feedback report, on Cloudflare at readqurantoday.com/feedback-mail.
 *
 * Only the website's server may call it, and Cloudflare sends only to the one confirmed address,
 * so nobody else can use it to send mail.
 *
 *   POST /feedback-mail   { id, kind, severity, source, message, email, details, shots }
 */
import { EmailMessage } from 'cloudflare:email';

const LABELS = { bug: 'Problem', suggestion: 'Suggestion', feature: 'Feature request', other: 'Other' };
const REPORTS = 'https://readqurantoday.com/feedback/reports/';

const reply = (status) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

// Headers carry only ASCII; a subject in Arabic or Malay is sent encoded
const header = (text) => `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(text)))}?=`;
const base64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out).replace(/.{76}/g, '$&\r\n');
};

/** The report as a plain-text email. */
export function compose(r, from, to) {
  const kind = LABELS[r.kind] || r.kind;
  const subject = `#${r.id} ${kind}${r.severity ? ` (${r.severity})` : ''}: ${String(r.message).replace(/\s+/g, ' ').slice(0, 60)}`;
  const body = [
    String(r.message),
    '',
    `${kind}${r.severity ? ` · ${r.severity}` : ''} · from ${r.source}`,
    r.details || '',
    r.shots ? `Screenshots: ${r.shots}` : '',
    r.email ? `Reply to: ${r.email}` : 'No email given',
    '',
    REPORTS,
  ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n');
  return [
    `From: The Great Quran feedback <${from}>`,
    `To: ${to}`,
    `Subject: ${header(subject)}`,
    `Message-ID: <feedback-${r.id}-${Date.now()}@readqurantoday.com>`,
    `Date: ${new Date().toUTCString()}`,
    r.email ? `Reply-To: ${r.email}` : null,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(body),
  ].filter((line) => line !== null).join('\r\n');
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply(405);
    const ips = env.SERVER_IPS.split(',');
    if (!ips.includes(request.headers.get('CF-Connecting-IP'))) return reply(403);
    let report;
    try {
      report = await request.json();
    } catch {
      return reply(400);
    }
    if (!Number.isInteger(report.id) || typeof report.message !== 'string') return reply(400);
    // The address is fixed by the binding; this only names it in the header
    const to = 'readqurantoday@outlook.com';
    await env.MAIL.send(new EmailMessage(env.FROM, to, compose(report, env.FROM, to)));
    return reply(204);
  },
};
