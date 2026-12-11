const { db, now, getSetting, setSetting } = require('./db');
const { DEFAULT_SETTINGS, DEFAULT_PAGES, SUPPORT_HTML, LOREM } = require('./content');
const posts = require('./posts');
const config = require('./config');

function seed() {
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (getSetting(k) === undefined) setSetting(k, v);
  }
  const insertPage = db.prepare('INSERT OR IGNORE INTO pages (slug, title, html, updated_at) VALUES (?,?,?,?)');
  for (const p of DEFAULT_PAGES) insertPage.run(p.slug, p.title, p.html, now());

  migrate();

  if (config.seedDemo && !getSetting('_demo_seeded')) {
    seedDemoPosts();
    setSetting('_demo_seeded', true);
  }
}

// One-time changes to existing sites. Each runs once and only touches content still at its old default.
// One-off data updates, run once each, in order, and remembered in the settings table.
// Add one when a change needs existing sites' data adjusted, e.g.:
//   '2027-01-rename-label': () => { if (getSetting('gallery_label') === 'Old') setSetting('gallery_label', 'New'); },
const MIGRATIONS = {
};
function migrate() {
  const done = getSetting('_migrations', []);
  for (const [name, fn] of Object.entries(MIGRATIONS)) {
    if (done.includes(name)) continue;
    fn();
    done.push(name);
  }
  setSetting('_migrations', done);
}

function seedDemoPosts() {
  const day = 864e5;
  const base = Date.now();
  const img = (n) => ({ src: `/img/demo/panel-${n}.svg`, alt: `Placeholder panel ${n}` });
  const at = (daysAgo) => new Date(base - daysAgo * day).toISOString();
  const articleBody = `
<p class="lede dropcap">${LOREM[0]} ${LOREM[1]}</p>
<p>${LOREM[2]}</p>
<blockquote class="pullquote pq-right"><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod.</p><p>— Placeholder attribution</p></blockquote>
<p>${LOREM[3]} ${LOREM[0]}</p>
<h2>Lorem ipsum dolor</h2>
<div class="flow-cols" data-type="flow-columns" data-count="2"><p>${LOREM[1]} ${LOREM[2]}</p><p>${LOREM[3]} ${LOREM[0]}</p><p>${LOREM[1]}</p></div>
<figure class="fig fig-wide" data-type="figure" data-layout="wide"><img src="/img/demo/panel-3.svg" alt="Placeholder spread"><figcaption>A placeholder spread. Captions sit beneath images.</figcaption></figure>
<p>${LOREM[2]}</p>
<div class="layout-cols" data-type="columns" data-count="2"><div class="layout-col" data-type="column"><h3>Lorem ipsum</h3><p>${LOREM[0]}</p></div><div class="layout-col" data-type="column"><h3>Dolor sit amet</h3><p>${LOREM[3]}</p></div></div>
<hr>
<p>${LOREM[1]}</p>`;

  const demo = [
    { type: 'dispatch', body: 'First pencils for the opening spread are done. Lorem ipsum dolor sit amet — more soon.', images: [img(1), img(2), img(3), img(4), img(5)], published_at: at(2) },
    { type: 'video', title: 'Studio tour: lorem ipsum dolor', video_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', body: 'Placeholder video post.', published_at: at(9) },
    { type: 'article', title: 'Lorem Ipsum: On Building a World', subtitle: 'A placeholder long-form article demonstrating the magazine layout.', cover_image: '/img/demo/panel-2.svg', body: articleBody, published_at: at(21) },
    { type: 'dispatch', body: 'Colour test for the hall scene. Which palette reads better?', images: [img(4), img(6)], published_at: at(40) },
    { type: 'dispatch', body: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Notes from the research trip.', images: [], published_at: at(58) },
    { type: 'article', title: 'Lorem Ipsum Dolor: Research Notes', subtitle: 'Another placeholder article.', cover_image: '/img/demo/panel-5.svg', body: articleBody, published_at: at(83) },
    { type: 'video', title: 'Inking process (placeholder)', video_url: 'https://youtu.be/aqz-KE-bpKQ', published_at: at(120) },
    { type: 'dispatch', body: 'Character sheet, early draft.', images: [img(6)], published_at: at(150) },
    { type: 'dispatch', body: 'Thumbnails for pages 1–12.', images: [img(1), img(2), img(3), img(4), img(5), img(6), img(1), img(2)], published_at: at(210) },
    { type: 'article', title: 'Where It Began (placeholder)', subtitle: 'Lorem ipsum dolor sit amet.', cover_image: '/img/demo/panel-1.svg', body: articleBody, published_at: at(300) },
    { type: 'dispatch', body: 'The first sketch. Lorem ipsum.', images: [img(3)], published_at: at(400) },
  ];
  for (const d of demo) {
    const { post, error } = posts.validate(d);
    if (error) throw new Error(`Demo seed failed: ${error}`);
    posts.insert(post, { is_demo: true });
  }
}

module.exports = { seed };
