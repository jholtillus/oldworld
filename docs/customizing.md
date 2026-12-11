# Customizing Old World

Most of Old World can be changed from the back end (`/admin`) without touching code. This guide goes from the easiest changes to the deepest.

- [1. In the back end (no code)](#1-in-the-back-end-no-code)
- [2. Replacing the placeholder images](#2-replacing-the-placeholder-images)
- [3. The menu and its pages](#3-the-menu-and-its-pages)
- [4. Default text and settings](#4-default-text-and-settings)
- [5. Look and feel: CSS](#5-look-and-feel-css)
- [6. Fonts](#6-fonts)
- [7. Post types](#7-post-types)
- [8. Changing the code](#8-changing-the-code)
- [Checklist: making it yours](#checklist-making-it-yours)

---

## 1. In the back end (no code)

### Settings

| Card | What you can change |
|---|---|
| **Progress bar** | The label ("Progress towards Issue #1"), the percentage, and whether it's shown |
| **Header** | Header artwork (upload any wide image, at least 2,400 px across), its height and focal point, whether the logo and tagline appear over it, the **logo**, the **small logo**, logo alt text, **site title** and **tagline** |
| **Profile shown next to posts** | Your name and profile picture beside each post |
| **Countdown** | A bar under the menu counting down to a date (a launch, a crowdfunding campaign), with an optional button |
| **Menu** | The dropdown button's label ("What is Old World?") and the gallery button's label ("Page Art") |
| **Crowdfunding button** | The message shown while it's inactive, and the campaign link (adding a link activates the button) |
| **Support the Project: shop** | Text above the shop button, the button text, the shop link, and the product carousel (it reads products from your shop automatically) |
| **Support the Project: other support link** | An optional link such as Ko-fi, Patreon or PayPal |
| **Post type names** | What the three post types are called, e.g. rename "Note" to "Update" or "Dispatch" |
| **Footer** | The footer text, e.g. "© Your Name. All rights reserved." |
| **Two-step sign-in** and **Account** | Turn on authenticator codes, and change your password |

### Logo and small logo

- **Logo:** shown large over the header art. A PNG or WebP with a transparent background works best, roughly 3:1 (e.g. 1600 × 520 px). Choose **Show the title as text instead** to use the site title in the site's typeface.
- **Small logo:** used in place of the site name in the menu bar (once you scroll past the header), at the top of the back end, on its sign-in screen and on the email confirmation pages. It's shown about 30 px tall, so short and wide works best.

### Colors

**Colors** lists every color on the site (page background, text, links, menu bar, buttons, progress bar, post types, article columns) with a color picker and a live preview. Each has a **Reset**, and **Reset all** restores the originals. Changes apply when you save.

### Menu pages

**Menu pages** edits each page's title (which is also its menu label) and text in the rich editor. You can add images with five layouts, pull quotes, sidebars, flowing or side-by-side columns, YouTube videos, headings, a lead paragraph, drop caps and text color.

### Email template

**Email template** changes the emails' header (text or an image), colors, typeface, subject lines, opening text, sign-off and footer note. A live preview shows the Daily, Weekly, Announcement and Confirmation emails, on computer or phone width. See [email.md](email.md).

### Community, sign-up and notifications

- **Community** (Settings card): turn comments on or off, hold new comments for approval, and set the prompt text.
- **Email & announcements → Sign-up prompt:** the "Follow along" box's title and text, whether it pops up for new visitors, and after how many seconds.
- **Notifications:** which notification types visitors can choose ([notifications.md](notifications.md)).

---

## 2. Replacing the placeholder images

The template ships with generated "Old World" placeholders in `public/img/`. Replace them with your own files, **keeping the same names and sizes**:

| File | Size | Used for |
|---|---|---|
| `logo.webp` | about 1600 × 520, transparent | The default header logo (you can also upload a logo in Settings instead) |
| `logo-800.webp` | 800 px wide | A smaller copy of `logo.webp`, for phones |
| `avatar-default.png` | 512 × 512 | Default profile picture next to posts (or upload one in Settings) |
| `favicon.ico` (in `public/`) | 48 × 48 | Browser tab icon |
| `favicon-16.png`, `favicon-32.png`, `favicon-48.png` | 16, 32, 48 | Browser tab icons |
| `apple-touch-icon.png` | 180 × 180 | iPhone and iPad home-screen icon |
| `icon-192.png`, `icon-512.png` | 192, 512 | Android and desktop app icons, notification icon, "Get the app" boxes |
| `icon-maskable-512.png` | 512 × 512, full-bleed square | Android adaptive icon. Keep the important part inside the central 80% circle. |
| `header-placeholder.webp` | any wide image, about 2400 px wide | Default header art (or upload yours in Settings → Header) |
| `demo/panel-*.svg` | | Art for the demo posts. Safe to delete once the demo posts are deleted. |

**Tips**
- Free tools such as [RealFaviconGenerator](https://realfavicongenerator.net/) produce all the icon sizes from one square image.
- The app's name, colors and icons are listed in `public/site.webmanifest`. Change `name`, `short_name`, `description`, `theme_color` and `background_color` there to match your site.
- After changing icons, bump the cache name in `public/sw.js` (`const CACHE = 'oldworld-v1'` → `'oldworld-v2'`) so installed apps pick up the new files.

---

## 3. The menu and its pages

The menu's structure is defined in `src/content.js`:

```js
const MENU = [
  { kind: 'dropdown', id: 'about', labelSetting: 'main_menu_label', primary: true,
    children: ['the-story', 'the-world', 'the-characters', 'the-creator'] },
  { kind: 'gallery', labelSetting: 'gallery_label' },
  { kind: 'page', slug: 'project-roadmap' },
  { kind: 'crowdfunding', label: 'Crowdfunding' },
  { kind: 'page', slug: 'support', support: true },
];
```

- **Menu item kinds:** `dropdown` (a button with pages under it), `page` (opens a page in the reading column), `gallery` (opens the Page Art gallery), `crowdfunding` (the campaign button).
- **Pages:** each `slug` refers to a page in the database. Add new pages to `DEFAULT_PAGES` in the same file, with a slug and title, and they're created on the next start. Their text is then edited in **Menu pages**.
- **Renaming:** to rename a page, change its title in **Menu pages**; the menu follows. You don't need to change the slug, which only appears in links (`/#/page/the-story`).
- **Removing a page:** take its slug out of `MENU` and `DEFAULT_PAGES`. The page itself stays in the database but is no longer shown.
- **Support page:** `support: true` gives the page the highlighted button style, and the shop and support link are added below its text automatically.
- **Privacy page:** it's linked in the footer, not the menu. Its default text describes how the site treats email addresses and statistics. Keep it accurate if you change those features.

---

## 4. Default text and settings

The starting values of every back-end setting are in `DEFAULT_SETTINGS` in `src/content.js`: site title, tagline, labels, the sign-up prompt text, digest times and so on. They only apply to a **new** site. Once a site has saved its settings, change them in the back end instead.

Other text lives in:

| Where | Text |
|---|---|
| `src/content.js` | Default page text (Lorem ipsum placeholders), the Support and Privacy page text, the menu |
| `src/seed.js` | The demo posts |
| `public/js/site.js` | Public site wording: buttons, prompts, the follow box, notifications, request-a-feature |
| `admin/js/admin.js` and `admin/index.html` | Back-end wording |
| `server.js` (`emailPage`, `prefsForm`, `nameForm`) | The confirm, sign-in, email-settings and unsubscribe pages |
| `src/email.js` | Email wording (most of it is also editable on the Email template page) |

---

## 5. Look and feel: CSS

| File | What's in it |
|---|---|
| `public/css/site.css` | Layout and components: header, menu, feed, cards, timeline, columns, gallery, community, buttons, phone layouts |
| `public/css/dark.css` | The dark palette (CSS variables) and dark-specific details |
| `public/css/rich.css` | Article and page typography: drop caps, pull quotes, figures, columns |
| `admin/css/admin.css` | The back end |

**Colors are CSS variables.** For example `--bg`, `--text`, `--poppy` (the main accent), `--button`, `--progress`, `--video`, `--dispatch` and `--article`. They're set in `dark.css`. The back end's **Colors** page overrides them without editing files. The list of colors it shows is `THEME_VARS` in `src/content.js`; add a variable there to make it adjustable.

**Buttons** are plain rectangles. The colour sits in a `::before` layer behind each button and each kind of button sets its colour through `--rb` (search `site.css` for "Buttons: plain rectangles"). For rounded corners, change `border-radius: 0 !important` in that rule.

**Phone layouts** are at `max-width: 860px` (timeline moves into the menu, tables stack) and `max-width: 1023px` (the menu becomes a ☰ button).

---

## 6. Fonts

Old World uses **Sorts Mill Goudy** (SIL Open Font License), installed from npm as `@fontsource/sorts-mill-goudy` and served by the site itself, with no outside font service.

To use another font from [Fontsource](https://fontsource.org/):

1. `npm install @fontsource/your-font`
2. In `server.js`, add it to the font list: `for (const font of ['sorts-mill-goudy', 'your-font'])`.
3. In `public/index.html` (and `admin/index.html` for the back end), add `<link rel="stylesheet" href="/vendor/fonts/your-font/400.css">`.
4. In `public/css/site.css`, change the font variables (`--display`, `--serif`, `--sans`) to `'Your Font', Georgia, serif`.

Emails use fonts already on readers' devices (Georgia or Helvetica), chosen on the Email template page, because email programs can't load web fonts reliably.

---

## 7. Post types

There are three post types. Their internal names never change, but what visitors see can be renamed in **Settings → Post type names**:

| Internal name | Default label | What it is |
|---|---|---|
| `dispatch` | Note | Up to 300 characters and up to 12 images |
| `video` | Video | A YouTube link with an optional title and text |
| `article` | Article | Long-form, rich text, cover image, standfirst |

The 300-character limit and 12-image limit are `DISPATCH_MAX` and `DISPATCH_MAX_IMAGES` in `src/posts.js` (and `DISPATCH_MAX` / `MAX_IMAGES` at the top of `admin/js/admin.js`).

---

## 8. Changing the code

Read [architecture.md](architecture.md) first: it maps every file. Some common changes:

- **Add a back-end setting:** add it to `DEFAULT_SETTINGS` in `src/content.js`. It's saved automatically by the Settings page if you add a field for it in `settingsView()` in `admin/js/admin.js`, and it's available to the public site as `S.your_setting` unless its name starts with `email_`.
- **Add a page to the back end:** add a link in `admin/index.html`, a route in `route()` in `admin/js/admin.js`, a `yourView()` function, and the API routes it needs under `api.` in `server.js`.
- **Change what's in the feed card:** see `card()` in `public/js/site.js`.
- **Change email layouts:** see `layout()` and `digestMessage()` in `src/email.js`.
- **Change a data structure:** tables are created in `src/db.js` (and in `src/analytics.js`, `src/push.js`, `src/security.js`, `src/requests.js`). If existing sites' data needs adjusting, add a one-off step to `MIGRATIONS` in `src/seed.js`.

After editing the back end's editor (`editor/editor.js`), rebuild it with `npm run build`.

---

## Checklist: making it yours

- [ ] **Settings:** site title, tagline, logo, small logo, header art, profile name and picture, footer text
- [ ] **Settings:** menu labels, progress bar, post-type names, shop link and label
- [ ] **Colors:** adjust to your art
- [ ] **Menu pages:** write your pages, including **Support the Project** and **Privacy**
- [ ] **Page gallery:** add your page art
- [ ] **Feed posts:** delete the demo posts
- [ ] **Email template:** header, colors, wording; send yourself a test
- [ ] **Replace the icons** in `public/img/`, and update `public/site.webmanifest`
- [ ] Set `PUBLIC_URL` and `MAIL_FROM` for your domain ([configuration.md](configuration.md))
- [ ] **Turn on two-step sign-in** ([security.md](security.md))
