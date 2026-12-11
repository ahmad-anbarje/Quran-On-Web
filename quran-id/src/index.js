/**
 * Quran ID sign-in for the Android app, on Cloudflare at readqurantoday.com/quran-id/.
 *
 * The app's Quran Foundation client is a server one, so the step that needs its secret runs here, never in the
 * app: the app signs in with PKCE, and this exchanges the code and renews the tokens. Nothing is stored or logged.
 *
 *   GET  /quran-id/callback   Quran ID returns here; the browser is passed on to the app that asked (state says which)
 *   POST /quran-id/token      { env, code, code_verifier }  ->  Quran Foundation's token response
 *   POST /quran-id/refresh    { env, refresh_token }        ->  Quran Foundation's token response
 */

const REDIRECT = 'https://readqurantoday.com/quran-id/callback';

// The apps a sign-in may return to, by the word state begins with
const APPS = { quran: 'com.readqurantoday.quran', dev: 'com.readqurantoday.quran.dev' };

const ENVS = {
  prelive: { token: 'https://prelive-oauth2.quran.foundation/oauth2/token', id: 'QF_CLIENT_PRELIVE', secret: 'QF_SECRET_PRELIVE' },
  production: { token: 'https://oauth2.quran.foundation/oauth2/token', id: 'QF_CLIENT_PRODUCTION', secret: 'QF_SECRET_PRODUCTION' },
};

const plain = (status, text) => new Response(text, {
  status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
});

/** Sends the browser on to the app, query and all; the code alone is of no use without the app's PKCE verifier. */
function callback(url) {
  const app = APPS[(url.searchParams.get('state') || '').split('.')[0]];
  if (!app) return plain(400, 'This sign-in did not come from the app.');
  return new Response(null, { status: 302, headers: { location: `${app}:/oauth2redirect${url.search}`, 'cache-control': 'no-store' } });
}

/** Asks Quran Foundation for tokens with the client's secret and hands back its answer as it is. */
async function exchange(request, env, grant) {
  let body;
  try { body = await request.json(); } catch { return plain(400, 'Expected JSON.'); }
  const target = ENVS[body.env];
  if (!target || !env[target.secret]) return plain(400, 'Unknown environment.');

  const form = grant === 'authorization_code'
    ? { grant_type: grant, code: body.code, code_verifier: body.code_verifier, redirect_uri: REDIRECT }
    : { grant_type: grant, refresh_token: body.refresh_token };
  if (Object.values(form).some((v) => typeof v !== 'string' || !v)) return plain(400, 'Missing field.');

  const r = await fetch(target.token, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: 'Basic ' + btoa(`${env[target.id]}:${env[target.secret]}`),
    },
    body: new URLSearchParams(form),
  });
  return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
    if (route === 'GET /quran-id/callback') return callback(url);
    if (route === 'POST /quran-id/token') return exchange(request, env, 'authorization_code');
    if (route === 'POST /quran-id/refresh') return exchange(request, env, 'refresh_token');
    return plain(404, 'Not found.');
  },
};
