# Contributing

Thanks for helping improve Old World. Bug reports, documentation fixes and features are all welcome.

## Reporting a bug

Open an issue with:
- what you did, what you expected, and what happened
- your setup: local, Docker Compose, SWAG installer or systemd; Node version; browser and device for display problems
- relevant log lines (see [docs/troubleshooting.md](docs/troubleshooting.md))

Never include your `.env`, keys, passwords or followers' addresses. Security problems go to [SECURITY.md](SECURITY.md), not public issues.

## Working on the code

```bash
git clone https://github.com/YOUR-GITHUB-NAME/oldworld.git
cd oldworld
npm install
cp .env.example .env
npm run dev
```

Read [docs/architecture.md](docs/architecture.md) for a map of the code.

## Guidelines

- **Keep it simple.** No front-end framework, no TypeScript, no CSS preprocessor, no new services (databases, queues, caches). One process, one SQLite file.
- **Few dependencies.** Prefer Node's built-in modules. A new dependency needs a good reason.
- **Privacy first.** No third-party scripts, trackers or fonts on the public site. Anything that stores personal data must be described on the Privacy page.
- **Safe by default.** Sanitize user HTML on the server, keep the Content Security Policy strict (no inline scripts without the nonce), rate-limit public forms.
- **Works everywhere.** Test on a phone-sized screen (320 px and up) and with the keyboard. Keep `aria-` labels and focus styles.
- **Plain language.** Text visitors and site owners see should be friendly and free of jargon.
- **Existing sites must keep working.** Schema changes go through `CREATE TABLE IF NOT EXISTS`, added columns, or a one-off step in `MIGRATIONS` (`src/seed.js`).
- **Match the style** of the surrounding code: 2-space indents, single quotes, semicolons, small functions, comments that explain why.

Before opening a pull request:
- `node --check` passes on the files you changed, and the site starts with a fresh `data/` folder
- you've clicked through what you changed, on desktop and phone widths
- documentation is updated if behavior or settings changed

## Pull requests

Keep each pull request to one change, describe what and why, and include screenshots for visual changes. By contributing, you agree that your contributions are licensed under the MIT License.
