# Old World

Open-source template for a personal site that chronicles a creative project (an album, a game, a book, a body of artwork): a feed of notes, videos and articles, menu pages, an image gallery ("See It"), a community with comments, follower emails, web push notifications, anonymous analytics and an installable app (PWA). "Old World" is the placeholder name throughout.

- Stack: Node 22.13+, Express 5, `node:sqlite`, sharp, sanitize-html, nodemailer, web-push. Plain JavaScript in the browser, no framework. TipTap editor bundled by esbuild on `npm install` (`npm run build`).
- Run locally: `npm install`, `cp .env.example .env`, `npm run dev` → http://localhost:3000 and /admin.
- Code map, data model and conventions: `docs/architecture.md`. All other docs are in `docs/`.
- Public site: `public/js/site.js` (one IIFE) and `public/css/`. Back end: `admin/js/admin.js` and `admin/css/admin.css`. Routes: `server.js`. Logic: `src/`.
- Defaults, menu and placeholder text: `src/content.js`. First-run seed and `MIGRATIONS`: `src/seed.js`.
- Keep it simple: no new services or frameworks, few dependencies, strict CSP (inline scripts need the nonce), sanitize user HTML on the server, no third-party trackers. See `CONTRIBUTING.md`.
- Check syntax with `node --check <file>`; there is no test suite.
