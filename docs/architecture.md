# Architecture

Old World is deliberately simple: one Node.js process, one SQLite file, one folder of images, and plain JavaScript in the browser. There is no build step for the site itself (only the back end's rich editor is bundled), no front-end framework and no external database or queue.

## Stack

| Part | Choice |
|---|---|
| Server | Node.js 22.13+, Express 5 |
| Database | SQLite through Node's built-in `node:sqlite` (WAL mode) |
| Images | `multer` for uploads, `sharp` to resize and convert to WebP |
| HTML safety | `sanitize-html` |
| Email | `nodemailer` over SMTP |
| Notifications | `web-push` (VAPID) |
| 2FA QR codes | `qrcode` |
| Rich editor | TipTap 3, bundled by `esbuild` on `npm install` |
| Font | Sorts Mill Goudy from `@fontsource`, served locally |
| Browser code | Plain JavaScript, no framework |

## File map

```
server.js              All routes: public pages and API, email pages, back-end API, headers, static files
src/
  config.js            Reads environment variables
  db.js                Opens the database, creates the main tables, getSetting/setSetting
  content.js           DEFAULT_SETTINGS, MENU, DEFAULT_PAGES, THEME_VARS, placeholder text
  seed.js              First-run setup: settings, pages, demo posts; MIGRATIONS for existing sites
  posts.js             Posts: create, update, sanitize, list, timeline, scheduling
  images.js            Upload processing (sizes, WebP), storage statistics, unused-image cleanup
  auth.js              Back-end password, sessions, sign-in throttling
  twofactor.js         TOTP two-step sign-in and recovery codes
  security.js          Security log and alert emails
  crypto.js            Email-address encryption, keyed hashes, signed tokens (uses EMAIL_KEY)
  email.js             Followers: sign-up, confirmation, preferences, digests, announcements, the send queue
  mailer.js            SMTP connection
  community.js         Members, comments, likes, moderation, the community feed and timeline
  push.js              Web Push subscriptions and sending
  analytics.js         Anonymous statistics: recording and reports
  requests.js          "Request a feature" submissions
  shop.js              Reads products from a shop (Shopify, WooCommerce, Squarespace, schema.org)
  ximport.js           Imports a public X (Twitter) post as a note
public/
  index.html           The single page of the public site (server fills in title, meta tags, nonce)
  js/site.js           The whole public site: feed, cards, lightbox, menu, pages, gallery, timeline,
                       community, follow box, notifications, install prompts, statistics
  css/site.css         Layout and components
  css/dark.css         Color variables
  css/rich.css         Article and page typography
  sw.js                Service worker: offline page, caching, push notifications
  site.webmanifest     App name, icons, colors
  offline.html         Shown when offline
  img/                 Logo, icons, placeholders
admin/
  index.html           The back end's single page
  js/admin.js          The whole back end: every view in admin's sidebar
  css/admin.css        Back-end styles
editor/editor.js       The rich editor (source); built to admin/js/editor.bundle.js
scripts/
  backup.js            Database backup
  disable-2fa.js       Emergency: turn off two-step sign-in
deploy/docker/         SWAG installer and server commands
Dockerfile             The container image
docker-compose.yml     Old World plus Caddy
Caddyfile              Caddy's site config
```

## How a page is served

1. A visitor opens `/` or `/post/123`. `renderIndex()` in `server.js` reads `public/index.html`, fills in the title, description, share-preview tags and a fresh CSP nonce, and embeds the public settings, the menu and post counts (`window.__OLDWORLD__`), plus the Colors page's overrides as a `<style>`.
2. `public/js/site.js` starts, builds the header and menu from the settings, and fetches `/api/posts` for the feed and `/api/timeline` for the timeline.
3. Menu pages (`#/page/slug`) and the gallery are fetched on demand (`/api/pages/:slug`, `/api/gallery`). Navigation uses the URL hash, so the page never reloads.
4. Images are served from `/uploads/` with long-lived cache headers; each upload exists in several widths and the browser picks one (`srcset`).

The back end works the same way: `admin/index.html` plus `admin/js/admin.js`, talking to `/admin/api/*`, which requires the sign-in cookie.

## Data

Main tables (`src/db.js`):

| Table | Holds |
|---|---|
| `posts` | All posts: type (`dispatch`, `video`, `article`), text, HTML body, images (JSON), status, dates, flags for emailed/pushed, `is_demo` |
| `pages` | Menu pages: slug, title, HTML |
| `settings` | Key/value JSON for every back-end setting. Keys starting with `_` are internal; keys starting with `email_` aren't sent to the browser. |
| `gallery` | See It gallery images, captions and order |
| `subscribers` | Followers: encrypted email, keyed hash, name, choices, status, tokens |
| `email_jobs` | The send queue |
| `announcements` | Sent announcements |
| `comments`, `likes` | Community |
| `post_edits` | Public edit history for posts |

Created by their own modules: `an_events` (analytics), `push_subs` (notifications), `security_log`, `feature_requests`.

Tables and columns are created with `CREATE TABLE IF NOT EXISTS` and checked columns on every start, so updates apply themselves. One-off data changes go in `MIGRATIONS` in `src/seed.js`; each runs once and is remembered.

## Background work

Timers in the same process (no separate worker). Scheduled posts need no timer: they're stored with a future date and simply appear once it arrives.

| Every | What |
|---|---|
| minute | Send queued emails; send daily or weekly digests when due; announce newly published posts by notification |
| day | Delete analytics records older than 13 months and security-log entries older than 180 days |

Because everything runs in one process, run **one** instance of the app per database.

## Adding a feature: an example

Say you want a "Guestbook" page:

1. **Data:** add `CREATE TABLE IF NOT EXISTS guestbook (...)` in a new `src/guestbook.js`, with functions to add and list entries.
2. **API:** in `server.js`, add `app.get('/api/guestbook', ...)` and `app.post('/api/guestbook', ...)` (reuse the honeypot, time-trap and rate-limit pattern from the sign-up route), plus back-end routes on `api` for moderation.
3. **Public site:** in `public/js/site.js`, add a view and a menu entry. Add a `kind` to `MENU` in `src/content.js` if it belongs in the menu.
4. **Back end:** a link in `admin/index.html`, a case in `route()` and a view function in `admin/js/admin.js`.
5. **Styles:** `public/css/site.css` and `admin/css/admin.css`.
6. **Privacy:** if it stores anything personal, update the Privacy page.

## Conventions

- No front-end framework, no TypeScript, no CSS preprocessor: files are served as written.
- All HTML from users goes through `sanitize-html` on the server.
- Inline `<script>` needs the request's nonce (`res.locals.nonce`); prefer external files.
- The public site supports phones from 320 px wide, keyboard navigation and screen readers. Keep `aria-` labels and focus styles when changing components.
- Text visitors see should be plain and friendly; avoid technical terms.
