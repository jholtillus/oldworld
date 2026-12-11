# Troubleshooting

First, look at the log:

| Setup | Command |
|---|---|
| Local | the terminal running `npm run dev` |
| Docker Compose | `sudo docker compose logs --tail 100 app` (and `caddy`) |
| SWAG installer | `sudo docker logs --tail 100 oldworld` (and `swag`) |
| systemd | `sudo journalctl -u oldworld -n 100` |

## Installing and starting

**`npm install` fails, or `node:sqlite` not found / `DatabaseSync is not a constructor`**
Node is too old. Run `node --version`; you need 22.13 or newer.

**`sharp` fails to install**
Usually an unsupported platform or an interrupted download. Delete `node_modules` and run `npm install` again. On Alpine Linux, use a Debian-based image instead.

**Build stops with "Killed", exit code 137, or the server freezes during `docker build`**
Out of memory. Add swap ([deploying.md](deploying.md#small-servers-add-swap)) and build again.

**`EADDRINUSE: address already in use :::3000`**
Something else is using the port. Stop it, or set `PORT=3001`.

**The admin password printed on first start is lost**
Set a new one from the server ([security.md](security.md#forgot-the-password)).

**Changes to `.env` have no effect**
Restart the site. With Docker Compose, `docker compose up -d` (a plain `restart` doesn't re-read `.env`). Check there are no quotes or spaces around values.

## HTTPS and the domain

**Caddy (Option A) can't get a certificate**
- The domain's A/AAAA records must point to this server: check with `dig +short example.com`. A stale AAAA record pointing elsewhere is a common cause.
- Ports 80 and 443 must be open in the provider's firewall.
- After several failures, Let's Encrypt waits before retrying; fix the cause and give it an hour.

**SWAG (Option B): the domain isn't on the certificate**
Follow the "ONE STEP LEFT" instructions the installer printed, or use `swag-set-domain.sh` ([deploy/docker/README.md](../deploy/docker/README.md)). Watch `sudo docker logs -f swag`.

**"Too many redirects"**
Usually a CDN set to connect to the server over HTTP while the server redirects to HTTPS. Set the CDN's origin protocol to HTTPS.

**502 Bad Gateway**
The app isn't running or the proxy can't reach it. Check the app's log. In Docker, the proxy must be on the same Docker network (the installer and Compose file handle this).

## Signing in

**"Too many attempts"**
Sign-in is throttled after 10 failures from one address in 15 minutes. Wait 15 minutes. Restarting the app also clears it.

**Signed out immediately, or can't stay signed in**
- In production, cookies are `Secure`: the site must be opened over HTTPS.
- Behind a proxy, `TRUST_PROXY_HOPS` must be right (1 for one proxy, 2 for a CDN plus proxy).
- Make sure `PUBLIC_URL` matches the address you're using, including `www` or not.

**Every visitor shows the same address in the security log, or everyone hits rate limits together**
`TRUST_PROXY_HOPS` is too low. Behind a CDN plus a proxy, set it to 2.

**Lost the phone for two-step sign-in**
[security.md](security.md#lost-your-phone).

## Email

**"Not set up" on the Email page**
`SMTP_HOST` is empty, or the site wasn't restarted.

**`535 Authentication Credentials Invalid`**
You're using the wrong kind of credentials. With Amazon SES, make them on the **SMTP settings** page; an IAM access key or a Mail Manager `inp-` ID won't work. Details: [email.md](email.md#3-create-smtp-credentials).

**Emails "waiting" but never sent**
The Status card on **Email & announcements** shows the last error. Sign-ups made before email was connected are sent once it is.

**Only my own address receives emails**
Your SES account is still in the sandbox. [Request production access](email.md#2-leave-the-sandbox).

**Emails go to spam**
Add DKIM and DMARC records, send from your own domain, set a mailing address. [email.md](email.md).

**The Follow box is missing**
In production, `EMAIL_KEY` isn't set or isn't 64 hex characters; the log says so.

## Notifications

**The Notifications button says notifications are blocked**
The visitor turned them off for the site in their browser settings; they must allow them there.

**Nothing happens on iPhone**
iOS only allows web notifications for sites added to the home screen (Share → Add to Home Screen), on iOS 16.4 or later.

**Notifications stopped after moving servers**
The database and `EMAIL_KEY` must move together. See [notifications.md](notifications.md#keys).

## The site

**My changes to CSS or JavaScript don't show**
Hard-refresh (Ctrl+Shift+R, or Cmd+Shift+R). Installed apps refresh on their next start. A CDN may also cache files for up to an hour; invalidate `/*` there if needed.

**Countries show as "unknown" in Analytics**
They come from a CDN header; without CloudFront or Cloudflare in front, there's no country. [deploying.md](deploying.md#behind-a-cdn).

**My own visits are counted**
[analytics-and-privacy.md](analytics-and-privacy.md#not-counting-yourself).

**Uploading many images fails**
Your proxy's upload limit is too low. Caddy (`request_body max_size`) and the nginx configs here allow 320 MB. A CDN may have its own limit.

**Shop products don't appear**
The shop must be reachable and expose products (Shopify, WooCommerce, Squarespace or schema.org product data). The list is cached for a few hours.

**The sign-up form says "Please try again"**
It was sent too quickly (the bot check), or Turnstile couldn't load. If you set Turnstile keys, check both are correct and the domain is added to the widget.

## Still stuck?

Search the repository's issues or open a new one, with the log lines, your setup (Compose, SWAG, systemd) and what you expected. Never post your `.env`.
