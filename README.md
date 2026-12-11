# Old World

**An open-source website for chronicling a creative project in public**: an album, a game, a book, a film, a body of artwork, anything made slowly over time.

Old World gives a creator a home on the web that they own. It combines a social-media-style update feed, long-form articles, a gallery, a community space for followers, email updates and an installable phone app, all in one small, self-hosted program. Readers don't need an account to look around. Followers can sign up by email to comment, like, and choose how often they hear from you.

![The Old World home page](docs/images/home.webp?v=2)

> "Old World" is a placeholder name. Everything you see (name, logo, colors, menu, text) is changed from the site's own back end, with no code needed. The [customization guide](docs/customizing.md) covers it all.

---

## Contents

- [What's included](#whats-included)
- [Screenshots](#screenshots)
- [Quick start (on your own computer)](#quick-start-on-your-own-computer)
- [Putting it online](#putting-it-online)
- [Documentation](#documentation)
- [How it's built](#how-its-built)
- [Requirements](#requirements)
- [License](#license)

---

## What's included

**The public site**
- **Update feed** with three kinds of posts: **Notes** (short posts with up to 12 swipeable images), **Videos** (YouTube), and **Articles** (magazine-style long reads with drop caps, pull quotes, figures and columns). All three names can be changed.
- **Filters and a timeline**: visitors filter by post type and jump through time with a Google Photos-style timeline. On phones, the timeline lives in the menu.
- **Pop-out columns**: posts, articles and menu pages open in a reading column over the feed, with a shareable link for each.
- **See It gallery**: a horizontal, swipeable gallery that slides open above the feed.
- **Menu** with a dropdown and top-level pages (about pages, roadmap, support…), all editable.
- **Header art and logo**, a **progress bar** ("Progress towards launch"), an optional **countdown bar**, and a disabled-until-ready **crowdfunding** button.
- **Support page** with your shop button, a product carousel read automatically from your shop (Shopify, WooCommerce, Squarespace and most others), and an optional link to Ko-fi, Patreon or similar.
- **Community**: a second feed where followers post questions and comments, with replies, likes, pinning and moderation. It has its own timeline.
- **Comments, likes and sharing** on every post. Sharing includes a generated share image.
- **Dark design** with plain rectangular buttons, a sea-and-storm palette and the Sorts Mill Goudy typeface. Every color can be changed from the back end.
- **Installable app (PWA)**: visitors can add the site to their home screen. It opens full screen and works offline for recently read pages.
- **App notifications**: visitors choose what each device is notified about (new notes, videos, articles, replies, announcements).
- **Request a feature**: a footer link that drops suggestions into a review list in the back end.

**Email**
- **Follow along** sign-up with double opt-in. Followers choose "any day a new post is made", "weekly update" or "only when the project is ready".
- **Daily and weekly digests** are sent automatically, plus **announcements** you write in the editor.
- **Email template editor** with live preview: colors, header, wording, sign-off.
- **Privacy built in**: addresses are encrypted at rest, every email has one-click unsubscribe, and there are no tracking pixels.

**The back end** (`/admin`)
- Write and edit posts with a rich editor: text color, image layouts, pull quotes, sidebars, columns, YouTube.
- Post from your phone, including importing a post from X with its images.
- **Analytics** built in and privacy-friendly: no cookies, no IP addresses stored, anonymous daily visitor codes.
- **Followers**, **Community moderation**, **Feature requests**, **Notifications**, **Colors**, **Email template**, **Storage** (image sizes, unused-image cleanup) and **Settings**.
- **Security**: two-step sign-in with an authenticator app, a security log with email alerts, rate limits and strict browser security headers.

## Screenshots

| | |
|---|---|
| ![Feed](docs/images/feed.webp?v=2) | ![Article in the reading column](docs/images/article.webp?v=2) |
| The feed with filters and timeline | An article in the pop-out reading column |
| ![See It gallery](docs/images/see-it.webp?v=2) | ![Support page](docs/images/support.webp?v=2) |
| The See It gallery | The Support page with shop and product carousel |
| ![Back end: posts](docs/images/admin-posts.webp?v=2) | ![Back end: colors](docs/images/admin-colors.webp?v=2) |
| The back end's post list | Change every color, with a live preview |
| ![Back end: email template](docs/images/admin-email-template.webp?v=2) | ![Back end: analytics](docs/images/admin-analytics.webp?v=2) |
| The email template editor | Privacy-friendly analytics |

<p align="center">
  <img src="docs/images/phone-home.webp?v=2" width="260" alt="On a phone">&nbsp;&nbsp;
  <img src="docs/images/phone-menu.webp?v=2" width="260" alt="Phone menu">
</p>

## Quick start (on your own computer)

You need **Node.js 22.13 or newer** ([download](https://nodejs.org/)) and **Git**.

```bash
git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git
cd oldworld
npm install
cp .env.example .env
```

Open `.env` in a text editor and set `ADMIN_PASSWORD` to a password of your choice. Then start the site:

```bash
npm run dev
```

- **Site:** http://localhost:3000
- **Back end:** http://localhost:3000/admin (username `admin` and the password you set)

The site starts with demo posts and placeholder pages so you can see everything working. Delete the demo posts from the back end's **Feed posts** page when you're ready.

Full walkthrough: [docs/getting-started.md](docs/getting-started.md).

## Putting it online

Old World runs anywhere Node.js or Docker runs. The guides cover three routes:

| Route | Best for | Guide |
|---|---|---|
| **Docker Compose with Caddy** | A fresh server (any provider). HTTPS is automatic. | [docs/deploying.md](docs/deploying.md#option-a-docker-compose-with-caddy-recommended-for-a-new-server) |
| **Docker behind SWAG** | A server that already hosts sites with the `linuxserver/swag` container | [deploy/docker/README.md](deploy/docker/README.md) |
| **Plain Node.js** with systemd and nginx | People who prefer no Docker | [docs/deploying.md](docs/deploying.md#option-c-plain-nodejs-with-systemd-and-nginx) |

A small server (1 GB of memory and a little swap) is plenty. Then set up [email](docs/email.md), turn on [two-step sign-in](docs/security.md#two-step-sign-in), and you're live.

## Documentation

| Guide | What it covers |
|---|---|
| [Getting started](docs/getting-started.md) | Running it locally, first sign-in, a tour of the back end |
| [Customizing](docs/customizing.md) | Name, logo, icons, colors, fonts, menu and pages, post types, text, and changing the code |
| [Configuration](docs/configuration.md) | Every setting in `.env` and in the back end |
| [Deploying](docs/deploying.md) | Docker Compose with Caddy, SWAG, plain Node.js, CDNs (CloudFront, Cloudflare), DNS |
| [Email](docs/email.md) | Amazon SES step by step, other providers, digests, announcements, deliverability |
| [App and notifications](docs/notifications.md) | The installable app, push notifications, iPhone notes |
| [Analytics and privacy](docs/analytics-and-privacy.md) | What's measured, what's never stored, your privacy page |
| [Security](docs/security.md) | Two-step sign-in, security log, headers, rate limits, origin lock, checklist |
| [Backups and updates](docs/backups-and-updates.md) | Nightly backups, restoring, updating safely |
| [Architecture](docs/architecture.md) | How the code is organized, the database, adding features |
| [Troubleshooting](docs/troubleshooting.md) | Real problems and their fixes |

## How it's built

- **Server:** Node.js 22 and Express 5. The database is SQLite through Node's built-in `node:sqlite`: one file, no database server to run.
- **Front end:** plain HTML, CSS and JavaScript, with no framework and no build step for the public site.
- **Editor:** TipTap (ProseMirror), bundled with esbuild when you run `npm install`.
- **Images:** resized to web sizes automatically with sharp; camera and location data is removed.
- **Email:** any SMTP service through nodemailer (Amazon SES recommended).
- **Push notifications:** standard Web Push (VAPID). No third-party account is needed.

It has about 10 dependencies in total, with no tracking scripts and no external services required to run it.

## Requirements

- **To run:** Node.js 22.13+ (or Docker), about 150 MB of memory, and disk for your images.
- **For email:** an SMTP sending service (Amazon SES costs about $0.10 per 1,000 emails).
- **For HTTPS:** a domain name pointed at your server. Caddy, SWAG or Certbot get the certificate for free.

## License

[MIT](LICENSE). Use it, change it, and build your own site with it. The bundled typeface, Sorts Mill Goudy, is licensed under the SIL Open Font License.

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
