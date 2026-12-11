// Products from your shop, shown as a carousel on the Support page.
// The shop's platform is detected automatically: Shopify, WooCommerce, Squarespace, or, failing those,
// product details embedded in the shop's pages (schema.org data that most shops include for search engines).
// Results are cached for a few hours; if the shop can't be reached, the last good list keeps showing.
const { getSetting, setSetting } = require('./db');
const { DEFAULT_SETTINGS } = require('./content');

const CACHE_HOURS = 6;
const MAX_PRODUCTS = 40;
const MAX_BYTES = 5 * 1024 * 1024;
const UA = 'Mozilla/5.0 (compatible; Old WorldSite/1.0; product carousel)';

let refreshing = null;

const clean = (s, n = 140) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, '’').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function safeUrl(u, base) {
  try {
    const url = new URL(u, base);
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

// Smaller image from the shop's own image service, where it has one.
function sizedImage(src) {
  if (!src) return '';
  try {
    const u = new URL(src);
    if (/(^|\.)shopify\.com$/.test(u.hostname) || u.pathname.startsWith('/cdn/shop/')) u.searchParams.set('width', '600');
    else if (/squarespace-cdn\.com$/.test(u.hostname)) u.searchParams.set('format', '750w');
    return u.href;
  } catch { return src; }
}

function money(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  try { return n.toLocaleString('en-US', { style: 'currency', currency: currency || 'USD', minimumFractionDigits: n % 1 ? 2 : 0 }); }
  catch { return `$${n}`; }
}

// Only public internet addresses may be fetched: never the server itself, its private network,
// or the cloud provider's internal metadata service.
const dns = require('node:dns').promises;
const net = require('node:net');
function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
}
async function publicUrl(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !privateAddress(host);
  try {
    const found = await dns.lookup(host, { all: true });
    return found.length > 0 && found.every((a) => !privateAddress(a.address));
  } catch { return false; }
}

async function get(url, accept = 'application/json') {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    let res;
    for (let hops = 0; ; hops++) { // follow redirects ourselves, checking each address
      if (hops > 4 || !(await publicUrl(url))) return null;
      res = await fetch(url, { headers: { Accept: accept, 'User-Agent': UA }, signal: ctl.signal, redirect: 'manual' });
      const loc = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!loc) break;
      url = new URL(loc, url).href;
    }
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return null;
    const text = await res.text();
    return text.length > MAX_BYTES ? null : { text, type: res.headers.get('content-type') || '', url: res.url || url };
  } catch { return null; } finally { clearTimeout(t); }
}
const getJSON = async (url) => { const r = await get(url); if (!r) return null; try { return JSON.parse(r.text); } catch { return null; } };

// ---- Shopify: /products.json ----
async function shopify(base) {
  const data = await getJSON(`${base}/products.json?limit=${MAX_PRODUCTS}`);
  if (!data || !Array.isArray(data.products)) return null;
  // Shopify's product list has no currency; the storefront's cart does.
  const cart = await getJSON(`${base}/cart.js`);
  const currency = (cart && cart.currency) || 'USD';
  return data.products.map((p) => {
    const vs = Array.isArray(p.variants) ? p.variants : [];
    const prices = vs.map((v) => Number(v.price)).filter((n) => n > 0);
    const low = prices.length ? Math.min(...prices) : 0;
    return {
      title: clean(p.title),
      url: safeUrl(`/products/${encodeURIComponent(p.handle)}`, base),
      image: sizedImage(safeUrl(p.images && p.images[0] && p.images[0].src, base)),
      price: (prices.length > 1 && Math.max(...prices) > low ? 'From ' : '') + money(low, currency),
      soldOut: vs.length > 0 && vs.every((v) => v.available === false),
    };
  });
}

// ---- WooCommerce: Store API ----
async function woocommerce(base) {
  const data = await getJSON(`${base}/wp-json/wc/store/v1/products?per_page=${MAX_PRODUCTS}`);
  if (!Array.isArray(data)) return null;
  return data.map((p) => {
    const pr = p.prices || {};
    const div = 10 ** (Number(pr.currency_minor_unit) || 0);
    return {
      title: clean(p.name),
      url: safeUrl(p.permalink, base),
      image: safeUrl(p.images && p.images[0] && (p.images[0].thumbnail || p.images[0].src), base),
      price: money(Number(pr.price) / div, pr.currency_code),
      soldOut: p.is_in_stock === false,
    };
  });
}

// ---- Squarespace: ?format=json on the shop page ----
async function squarespace(base, shopPath) {
  for (const path of [shopPath, '/shop', '/store', '/products'].filter(Boolean)) {
    const data = await getJSON(`${base}${path}${path.includes('?') ? '&' : '?'}format=json`);
    const items = data && (data.items || (data.collection && data.items));
    if (!Array.isArray(items) || !items.length) continue;
    const list = items.filter((i) => i.structuredContent || i.productType !== undefined || i.variants);
    if (!list.length) continue;
    return list.map((i) => {
      const sc = i.structuredContent || i;
      const v = (sc.variants || [])[0] || {};
      const cents = v.onSale ? v.salePrice : v.price;
      const p = v.priceMoney || (v.salePriceMoney && v.onSale ? v.salePriceMoney : null);
      return {
        title: clean(i.title),
        url: safeUrl(i.fullUrl, base),
        image: sizedImage(safeUrl(i.assetUrl, base)),
        price: p ? money(p.value, p.currency) : money(Number(cents) / 100, 'USD'),
        soldOut: (sc.variants || []).length > 0 && (sc.variants || []).every((x) => !x.unlimited && Number(x.qtyInStock) <= 0),
      };
    });
  }
  return null;
}

// ---- Any other shop: schema.org Product data in the page (JSON-LD) ----
function ldProducts(html, pageUrl) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const type = [].concat(n['@type'] || []);
    if (type.includes('Product')) {
      const offer = [].concat(n.offers || [])[0] || {};
      const img = [].concat(n.image || [])[0];
      out.push({
        title: clean(n.name),
        url: safeUrl(n.url || offer.url || pageUrl, pageUrl),
        image: sizedImage(safeUrl(typeof img === 'object' ? img && (img.url || img.contentUrl) : img, pageUrl)),
        price: money(offer.price || offer.lowPrice, offer.priceCurrency),
        soldOut: /OutOfStock|SoldOut/i.test(offer.availability || ''),
      });
    }
    if (n.item) walk(n.item);
    for (const k of ['@graph', 'itemListElement', 'hasPart', 'mainEntity']) if (n[k]) walk(n[k]);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* skip malformed blocks */ }
  }
  return out;
}

async function embedded(base, shopPath) {
  let found = [];
  for (const path of [shopPath || '/', '/shop', '/store', '/products', '/collections/all']) {
    const r = await get(`${base}${path}`, 'text/html');
    if (r) found = found.concat(ldProducts(r.text, r.url));
    if (found.length >= 3) break;
  }
  return found.length ? found : null;
}

async function fetchProducts(shopUrl) {
  const u = new URL(shopUrl);
  const base = u.origin;
  const shopPath = u.pathname && u.pathname !== '/' ? u.pathname + u.search : '';
  const tries = [['Shopify', () => shopify(base)], ['WooCommerce', () => woocommerce(base)],
    ['Squarespace', () => squarespace(base, shopPath)], ['product pages', () => embedded(base, shopPath)]];
  for (const [platform, fn] of tries) {
    let list = null;
    try { list = await fn(); } catch { list = null; }
    if (list && list.length) {
      const seen = new Set();
      const products = list.filter((p) => p.title && p.url && p.image && !seen.has(p.url) && seen.add(p.url)).slice(0, MAX_PRODUCTS);
      if (products.length) return { platform, products };
    }
  }
  return null;
}

function shopSource() {
  const s = getSetting('shop_feed_url', DEFAULT_SETTINGS.shop_feed_url) || getSetting('shop_url', '');
  return safeUrl(s) || '';
}

// Refreshes the cached list. Never throws; keeps the old list if the shop can't be read.
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const source = shopSource();
    const prev = getSetting('shop_products_cache', null) || {};
    if (!source) return prev;
    const r = await fetchProducts(source);
    const now = new Date().toISOString();
    const next = r
      ? { source, platform: r.platform, products: r.products, updated_at: now, checked_at: now, error: '' }
      : { ...prev, checked_at: now, error: `Could not read products from ${new URL(source).hostname}.` };
    setSetting('shop_products_cache', next);
    return next;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

// Cached list; starts a background refresh when it's old or the shop address changed.
function cached() {
  const c = getSetting('shop_products_cache', null) || {};
  const source = shopSource();
  const stale = !c.checked_at || Date.now() - Date.parse(c.checked_at) > CACHE_HOURS * 3600e3 || c.source !== source;
  if (source && stale) refresh().catch(() => {});
  return c.source === source ? c : { products: [] };
}

module.exports = { cached, refresh, fetchProducts, ldProducts, shopSource, publicUrl };
