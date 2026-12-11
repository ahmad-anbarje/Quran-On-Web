# quran-id

The Android app's Quran ID sign-in helper, a Cloudflare Worker at `readqurantoday.com/quran-id/`.

The app's Quran Foundation client is a server client, so the steps that need its secret run here, never in the app:

- `GET /quran-id/callback`: Quran ID returns here after sign-in; the browser is passed on to the app that asked.
- `POST /quran-id/token`: the app's code and PKCE verifier, exchanged for tokens.
- `POST /quran-id/refresh`: a refresh token, exchanged for new tokens.

Nothing is stored or logged.

## Deploy

```bash
cd quran-id
npx wrangler login
npx wrangler secret put QF_SECRET_PRELIVE
npx wrangler secret put QF_SECRET_PRODUCTION
npx wrangler deploy
```

The secrets come from the Developer Console (dev-console.quran.foundation), the app's Credentials page; rotating one there means setting it here again.
