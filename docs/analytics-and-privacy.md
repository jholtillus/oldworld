# Analytics and privacy

Old World has its own visitor statistics, so it needs no Google Analytics or other tracking service, and shows no cookie banner. Nothing on the public site loads from another company's servers except YouTube videos, and those only after a visitor presses play.

## What the Analytics page shows

- Visitors and page views per day
- Top posts and pages
- Where visitors came from (other sites, search engines, social networks, your emails), including `utm_campaign` tags
- Countries, devices, browsers and operating systems
- New followers, update emails opened through to the site, shop clicks
- Engagement: likes, comments, shares, video plays, time spent reading articles, app installs

Choose a date range at the top. Detailed records are kept 13 months.

## How visitors are counted without tracking them

For each event, the server stores: the date and time, what happened, which page or post, the referring site's name, the country, and the device type, browser and operating system.

It does **not** store IP addresses, cookies, names or email addresses.

To count unique visitors, the server makes a short code from the visitor's connection details and a random value that changes every day and is then discarded. The same person gets a new, unconnectable code each day, so nobody can be followed from day to day, and the code can't be turned back into an address. Bots and link-preview fetchers are ignored.

**Countries** come from your CDN's country header (CloudFront or Cloudflare). Without a CDN, countries show as unknown. See [deploying.md](deploying.md#behind-a-cdn).

## Not counting yourself

Your visits aren't counted while you're signed in to the back end on that browser. On the **Analytics** page, **Don't count this device** leaves the current browser out even when signed out, and **link for your other devices** gives a private link: open it once on each phone, tablet or browser. **Make a new link** stops the old one from working.

## Followers' data

| Data | How it's kept |
|---|---|
| Email addresses | Encrypted with `EMAIL_KEY` (AES-256-GCM). The key isn't stored in the database or backups. A keyed hash is used to find duplicates without decrypting. |
| Names (optional) | Stored in the database; shown on comments |
| Choices (daily, weekly, announcements) | Stored in the database |
| Comments and likes | Stored in the database; members can delete their own comments |
| Notification subscriptions | The push service's address for that device, and the visitor's choices |

People can unsubscribe with one click from any email, and are removed completely by **Followers → Delete** in the back end. **Followers → Download spreadsheet (CSV)** gives a copy for your own records.

## The Privacy page

A default **Privacy** page is created, linked in the footer. It describes how the site treats addresses and statistics. Review and edit it in **Menu pages**, and keep it accurate if you change these features, add other services, or operate where specific rules apply (GDPR in the EU and UK, CCPA in California and so on). This documentation isn't legal advice.

## Turning features off

- **Statistics:** remove the `Track` module in `public/js/site.js` ("Anonymous statistics"), or the `/api/a` route in `server.js`.
- **Sign-ups and community:** leave `EMAIL_KEY` empty in production.
- **Comments only:** untick **Comments are open** in **Community**.
