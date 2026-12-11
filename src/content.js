// Default settings, menu structure and placeholder page content.

const DEFAULT_SETTINGS = {
  site_title: 'Old World',
  tagline: 'Chronicling the making of a graphic novel',
  header_image: '/img/header-placeholder.webp',
  header_height: 56, // percent of viewport height
  header_focus: '50% 50%', // CSS object-position for the artwork
  header_show_text: true,
  logo_image: '/img/logo.webp', // shown over the header art in place of the title text
  logo_alt: 'Old World',
  small_logo_image: '', // small logo used instead of the site name in the menu bar, the back end and email pages
  keep_original_uploads: false,
  theme_colors: {}, // overrides from the Colors page, e.g. { "--bg": "#101010" } // keep the untouched original of each upload in uploads/originals
  author_name: 'Old World', // name shown next to posts
  author_avatar: '/img/avatar-default.png', // profile picture shown next to posts
  // Countdown bar under the menu (only shown when enabled and given a date)
  countdown_enabled: false,
  countdown_label: 'Crowdfunding for Issue #1 opens in',
  countdown_target: '',
  countdown_done_text: '',
  countdown_link_url: '',
  countdown_link_label: '',
  main_menu_label: 'What is Old World?',
  progress_label: 'Progress towards Issue #1',
  progress_percent: 18,
  progress_visible: true,
  type_labels: { video: 'Video', dispatch: 'Note', article: 'Article' },
  crowdfunding_enabled: false,
  crowdfunding_message: 'Issue #1 is not yet crowdfunding.',
  crowdfunding_url: '',
  support_external_url: '',
  support_external_label: 'Support on another platform',
  shop_label: 'Prints, books and other things I make.',
  shop_button: 'Visit the shop',
  shop_url: '',
  shop_carousel_enabled: true, // product carousel on the Support page
  shop_feed_url: '', // shop the carousel reads products from (e.g. https://yourshop.com); empty = the shop link above
  gallery_label: 'Page Art',
  footer_text: '© Old World. All rights reserved.',
  // Community
  comments_enabled: true,
  comments_require_approval: false, // hold new comments until approved in the admin
  community_prompt: 'Ask a question or make a comment',
  // Follow-along sign-up
  signup_title: 'Sign up to follow along',
  signup_text: 'Get Old World news by email. Choose how often you hear from us.',
  signup_prompt_enabled: true,
  signup_prompt_delay: 12, // seconds before the prompt appears for new visitors
  // Email sending (private)
  email_reply_to: '',
  email_test_address: '',
  email_postal_address: '',
  email_timezone: 'America/New_York',
  email_digest_hour: 18, // local hour the daily and weekly emails go out
  email_weekly_day: 5, // 0 = Sunday … 6 = Saturday
};

// Colours editable on the admin Colors page: CSS variable, label, group, default (dark theme).
const THEME_VARS = [
  ['--bg', 'Page background', 'Page', '#141c1e'],
  ['--surface', 'Cards and panels', 'Page', '#1c2629'],
  ['--surface-2', 'Raised areas and inputs', 'Page', '#253236'],
  ['--line', 'Borders and dividers', 'Page', '#354549'],
  ['--text', 'Text', 'Text', '#e9e6dc'],
  ['--heading', 'Headings', 'Text', '#f0eadb'],
  ['--muted', 'Secondary text (dates, notes)', 'Text', '#9ba8a8'],
  ['--verdigris', 'Links', 'Text', '#9fc6c4'],
  ['--nav-bg', 'Menu bar', 'Menu and buttons', '#10171a'],
  ['--poppy', '“What is Old World?” button, likes', 'Menu and buttons', '#8f4f3a'],
  ['--sun', 'Support the Project button', 'Menu and buttons', '#dcc791'],
  ['--mist', 'Follow along button, countdown button', 'Menu and buttons', '#5e7f99'],
  ['--button', 'Main buttons (Post, Read, Update Feed…)', 'Menu and buttons', '#3f5f60'],
  ['--button-text', 'Text on buttons', 'Menu and buttons', '#f5f1e6'],
  ['--track', 'Progress bar background', 'Progress and countdown', '#213039'],
  ['--progress', 'Progress bar fill', 'Progress and countdown', '#5e7f99'],
  ['--progress-2', 'Progress bar fill (light end)', 'Progress and countdown', '#a6bfd0'],
  ['--countdown-bg', 'Countdown bar', 'Progress and countdown', '#172229'],
  ['--video', 'Video posts', 'Post types', '#cf8f72'],
  ['--dispatch', 'Notes', 'Post types', '#8fb1cc'],
  ['--article', 'Articles', 'Post types', '#93b8a8'],
  ['--vellum', 'Article and page columns', 'Articles and pages', '#192124'],
  ['--ink', 'Text in columns', 'Articles and pages', '#e6e2d6'],
  ['--rubric', 'Drop caps, pull quotes, section labels', 'Articles and pages', '#d8ab6c'],
];

// Settings that may be exposed to the public site (email_* settings stay private).
const PUBLIC_SETTING_KEYS = Object.keys(DEFAULT_SETTINGS).filter((k) => !k.startsWith('email_'));

// Menu structure. Page slugs map to rows in the `pages` table (titles editable in the admin).
const MENU = [
  { kind: 'dropdown', id: 'about', labelSetting: 'main_menu_label', primary: true,
    children: ['the-story', 'the-world', 'the-characters', 'the-creator'] },
  { kind: 'gallery', labelSetting: 'gallery_label' },
  { kind: 'page', slug: 'project-roadmap' },
  { kind: 'crowdfunding', label: 'Crowdfunding' },
  { kind: 'page', slug: 'support', support: true },
];

// Pages editable in the admin (everything the menu opens as a text column, plus the privacy notice).
const MENU_PAGES = MENU.flatMap((m) => (m.kind === 'dropdown' ? m.children : m.kind === 'page' ? [m.slug] : [])).concat(['privacy']);

const PRIVACY_HTML = `<p class="lede">If you sign up to follow Old World, this is what happens to your email address.</p>
<h3>What is kept</h3>
<p>Only your email address, the updates you chose, and the dates you signed up and confirmed. No names, tracking pixels or advertising profiles.</p>
<h3>How it is protected</h3>
<p>Your address is encrypted before it is stored, and the key is kept separately from the database. It is never sold, shared or shown publicly.</p>
<h3>What you will receive</h3>
<p>Only the updates you chose, plus a single message when the book is ready. Every email has a link to change your choices or unsubscribe instantly.</p>
<h3>Removing your address</h3>
<p>Unsubscribe from any email. To have your address deleted entirely, reply to any Old World email and ask.</p>
<h3>Visitor statistics</h3>
<p>The site counts visits to learn which posts people read and where they find Old World. It uses no cookies and stores no IP addresses or anything else that identifies you. Each visit is counted with an anonymous code that changes every day, so no one can follow you from one day to the next. Detailed records are deleted after 13 months.</p>`;

const SUPPORT_HTML = `<p class="lede">This project is made slowly and by hand. If you'd like to help it keep going, here are a few ways to support it.</p>
<p>Edit this page under <strong>Admin → Menu pages → Support the Project</strong>. The shop button, product carousel and an optional support link (for example Ko-fi or Patreon) are added below this text automatically.</p>`;

const LOREM = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer posuere erat a ante venenatis dapibus posuere velit aliquet. Cras mattis consectetur purus sit amet fermentum. Maecenas faucibus mollis interdum.',
  'Vestibulum id ligula porta felis euismod semper. Nullam quis risus eget urna mollis ornare vel eu leo. Donec ullamcorper nulla non metus auctor fringilla. Aenean lacinia bibendum nulla sed consectetur.',
  'Curabitur blandit tempus porttitor. Etiam porta sem malesuada magna mollis euismod. Praesent commodo cursus magna, vel scelerisque nisl consectetur et. Sed posuere consectetur est at lobortis.',
  'Fusce dapibus, tellus ac cursus commodo, tortor mauris condimentum nibh, ut fermentum massa justo sit amet risus. Morbi leo risus, porta ac consectetur ac, vestibulum at eros.',
];

function loremPage(title, { image = true } = {}) {
  return [
    `<p class="lede">${LOREM[0]}</p>`,
    image ? `<figure class="fig fig-full"><img src="/img/demo/panel-1.svg" alt="Placeholder artwork"><figcaption>Placeholder artwork — replace in the admin.</figcaption></figure>` : '',
    `<p>${LOREM[1]}</p>`,
    `<h2>${title}: lorem ipsum</h2>`,
    `<p>${LOREM[2]}</p>`,
    `<blockquote class="pullquote"><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p></blockquote>`,
    `<p>${LOREM[3]}</p>`,
  ].join('\n');
}

const DEFAULT_PAGES = [
  ['the-story', 'The Story'],
  ['the-world', 'The World'],
  ['the-characters', 'The Characters'],
  ['the-creator', 'The Creator'],
  ['project-roadmap', 'Project Roadmap'],
  ['support', 'Support the Project'],
  ['privacy', 'Privacy'],
].map(([slug, title]) => ({
  slug,
  title,
  html: slug === 'support' ? SUPPORT_HTML : slug === 'privacy' ? PRIVACY_HTML : loremPage(title),
}));

const PRIVACY_STATS_HTML = `<h3>Visitor statistics</h3>
<p>The site counts visits to learn which posts people read and where they find Old World. It uses no cookies and stores no IP addresses or anything else that identifies you. Each visit is counted with an anonymous code that changes every day, so no one can follow you from one day to the next. Detailed records are deleted after 13 months.</p>`;

module.exports = { PRIVACY_STATS_HTML, THEME_VARS, DEFAULT_SETTINGS, PUBLIC_SETTING_KEYS, MENU, MENU_PAGES, DEFAULT_PAGES, SUPPORT_HTML, LOREM };
