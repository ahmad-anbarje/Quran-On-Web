# feedback-mail

Emails each new feedback report to readqurantoday@outlook.com, a Cloudflare Worker at `readqurantoday.com/feedback-mail`.

- The feedback service posts a short summary after saving a report (message, kind, details, screenshot count), at most 20 a day.
- Only the website's server may call it (`SERVER_IPS`), and Cloudflare sends only to the address confirmed in Email Routing.
- Screenshots and the sender's IP address are never emailed; the email links to the reports page.

## Deploy

Once, in the Cloudflare dashboard: **Email → Email Routing** on readqurantoday.com, enable it, and confirm readqurantoday@outlook.com as a destination address.

```bash
cd feedback-mail
npx wrangler deploy
```

If the server's address changes, update `SERVER_IPS` in `wrangler.toml` and deploy again.
