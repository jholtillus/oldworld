# Getting started

This guide runs Old World on your own computer, signs you in to the back end, and gives a tour of what's there. It takes about ten minutes. When you're happy with it, [deploy it](deploying.md).

## 1. Install the tools

| Tool | Why | Get it |
|---|---|---|
| **Node.js 22.13 or newer** | Runs the site | [nodejs.org](https://nodejs.org/), the "LTS" download. Check with `node --version`. |
| **Git** | Downloads the code and later updates | [git-scm.com](https://git-scm.com/) |
| A text editor | Edits the settings file | Any: VS Code, Notepad, TextEdit (in plain-text mode) |

> **Why Node 22.13+?** Old World uses Node's built-in SQLite database (`node:sqlite`), which needs a recent Node. Nothing else needs to be installed: there's no separate database server.

## 2. Download and install

```bash
git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git
cd oldworld
npm install
```

`npm install` downloads the dependencies and builds the back end's text editor. It takes a minute or two. If you forked the repository, use your fork's address in the first line.

## 3. Create your settings file

```bash
cp .env.example .env
```

Open `.env` and set at least:

```ini
ADMIN_PASSWORD=choose-a-long-password
```

Everything else can stay as it is for now. If `ADMIN_PASSWORD` is left empty, a random password is generated on first start and printed in the terminal.

You don't need an `EMAIL_KEY` locally: when it's empty and `NODE_ENV` isn't `production`, a throwaway key is created in `.dev-email-key` so sign-ups and the community work. On a server you must set your own (see [configuration.md](configuration.md#the-email-key)).

Emails won't actually be sent until you add an [SMTP service](email.md); until then they wait in a queue, which is fine for trying things out.

Every setting is explained in [configuration.md](configuration.md).

## 4. Start it

```bash
npm run dev
```

You'll see `Old World running at http://localhost:3000`.

- **The site:** http://localhost:3000
- **The back end:** http://localhost:3000/admin. Sign in with username `admin` (or your `ADMIN_USERNAME`) and your password.

`npm run dev` restarts automatically when you change server code. Use `npm start` to run without watching.

On the first start, Old World creates its database in `data/`, with:
- **demo posts:** a few notes, videos and articles with placeholder art, so the feed isn't empty;
- **placeholder menu pages:** The Story, The World, The Characters, The Creator, Project Roadmap, Support the Project, and Privacy;
- **default settings:** the name "Old World", the placeholder logo, colors and so on.

Uploaded images go in `uploads/`. Both folders are ignored by Git.

> To start over completely, stop the site, delete the `data/` and `uploads/` folders, and start it again. Set `SEED_DEMO=0` in `.env` to start without demo posts.

## 5. A tour of the back end

| Section | What it's for |
|---|---|
| **Feed posts** | Every post. Edit, view or delete them, and remove the demo posts. |
| **Analytics** | Visitors, sources, top posts, sign-ups and engagement ([details](analytics-and-privacy.md)) |
| **New post: Video / Note / Article** | The three post composers. Articles use the full rich editor. |
| **See It gallery** | Images for the "See It" gallery. Drag to reorder, and add captions. |
| **Menu pages** | The text of each menu page: about pages, roadmap, support and privacy. |
| **Followers** | Everyone who signed up by email, with their choices. Export to CSV, or block someone from commenting. |
| **Community** | Moderate comments: reported, waiting for approval, hidden, pinned. Community settings live here too. |
| **Feature requests** | Suggestions sent with the footer's "Request a feature" link |
| **Email & announcements** | Sending status, test emails, write an announcement, digest schedule, sender details, the sign-up prompt |
| **Email template** | The look and wording of emails, with a live preview |
| **Notifications** | Which app notifications visitors can choose, and alerts on your own devices |
| **Settings** | Name, tagline, logo, header art, progress bar, countdown, menu labels, shop, post-type names, footer, password, two-step sign-in |
| **Colors** | Every color on the site, with a live preview |
| **Storage** | Disk use, image sizes, unused-image cleanup, backup notes |
| **Security log** | Sign-ins, failed attempts, lockouts and important changes, with email alerts |

You can also post straight from the public site: while you're signed in to the back end, a composer appears at the top of the feed.

## 6. Make it yours

Head to [customizing.md](customizing.md): change the name, logo, colors, menu pages and the rest, most of it without touching code.

## Next steps

1. [Customize it](customizing.md)
2. [Deploy it](deploying.md)
3. [Set up email](email.md)
4. [Secure it](security.md): turn on two-step sign-in
5. [Set up backups](backups-and-updates.md)
