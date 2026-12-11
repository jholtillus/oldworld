(() => {
  'use strict';
  const BOOT = window.__OLDWORLD__ || {};
  const S = BOOT.settings || {};
  const TYPES = ['video', 'dispatch', 'article'];
  const LABELS = S.type_labels || { video: 'Video', dispatch: 'Dispatch', article: 'Article' };
  const ICONS = {
    video: '<svg viewBox="0 0 24 24"><path d="M4 5h11a2 2 0 0 1 2 2v2.5l4-2.5v10l-4-2.5V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/></svg>',
    dispatch: '<svg viewBox="0 0 24 24"><path d="M3 4h18v12H8l-5 4z"/></svg>',
    article: '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM8 10h8v1.6H8zm0 3.5h8v1.6H8zm0 3.5h5v1.6H8z"/></svg>',
  };

  // Images uploaded through the admin come in several sizes; let the browser pick the one that fits.
  const isOpt = (src) => /^\/uploads\/[\w-]+\.webp$/.test(String(src || '')) && !/-(640|1600)\.webp$/.test(src);
  const sized = (src, w) => (isOpt(src) ? src.replace(/\.webp$/, `-${w}.webp`) : src);
  const srcsetOf = (src) => (isOpt(src) ? `${sized(src, 640)} 640w, ${sized(src, 1600)} 1600w, ${src} 3000w` : null);
  const responsive = (img, sizes) => { const set = srcsetOf(img.getAttribute('src')); if (set) { img.srcset = set; img.sizes = sizes; } return img; };
  const AVATAR = sized(S.author_avatar || '/img/avatar-default.png', 640);
  const AUTHOR = S.author_name || S.site_title || '';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const el = (tag, attrs = {}, html) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    if (html != null) n.innerHTML = html;
    return n;
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJSON = async (url, opts) => {
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  };

  /* ---------- Artwork protection: discourages saving images (right-click, drag, long-press) ---------- */
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('img, picture, .car-slide, .gal-item, .lightbox, .media, .sp-img, .panel-cover, .hero')) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (e.target.closest('img, picture')) e.preventDefault(); });

  /* ---------- Anonymous statistics (no cookies, nothing personal; see src/analytics.js) ---------- */
  const Track = (() => {
    const inApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    function send(o) {
      try {
        const body = JSON.stringify({ ...o, app: inApp() });
        if (navigator.sendBeacon && navigator.sendBeacon('/api/a', new Blob([body], { type: 'text/plain' }))) return;
        fetch('/api/a', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
      } catch { /* statistics never get in the way */ }
    }
    let first = true, last = '';
    function view(path, post) {
      if (path === last) return;
      last = path;
      const o = { t: 'view', p: path, post: post || undefined };
      if (first) {
        const q = new URLSearchParams(location.search);
        Object.assign(o, { first: true, ref: document.referrer, utm: q.get('utm_source') || q.get('ref') || '', camp: q.get('utm_campaign') || '' });
        // Take the email tag back out of the address, so it isn't copied when someone shares the link.
        if (q.has('utm_source') || q.has('utm_campaign')) {
          ['utm_source', 'utm_campaign', 'utm_medium', 'utm_content', 'ref'].forEach((k) => q.delete(k));
          history.replaceState(history.state, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
        }
        first = false;
      }
      send(o);
    }
    const event = (t, v, extra = {}) => send({ t, v: v == null ? '' : String(v), ...extra });
    return { view, event };
  })();
  const navH = () => $('#mainnav').offsetHeight;

  const plural = (w) => (/(s|x|z|ch|sh)$/i.test(w) ? `${w}es` : `${w}s`);
  const monthKey = (iso) => iso.slice(0, 7);
  const monthName = (key, style = 'long') => {
    const [y, m] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(undefined, { month: style, year: 'numeric', timeZone: 'UTC' });
  };
  const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const relDate = (iso) => {
    const d = (Date.now() - new Date(iso)) / 1000;
    if (d < 60) return 'just now';
    if (d < 3600) return `${Math.floor(d / 60)}m ago`;
    if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
    if (d < 86400 * 7) return `${Math.floor(d / 86400)}d ago`;
    return fmtDate(iso);
  };
  const linkify = (text) => esc(text).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

  /* ---------------- Header, progress, footer ---------------- */
  function applySettings() {
    const hero = $('#hero');
    const art = $('#hero-art');
    art.src = S.header_image || '/img/header-placeholder.webp';
    responsive(art, '100vw');
    art.alt = S.site_title ? `${S.site_title} header artwork` : '';
    art.style.objectPosition = S.header_focus || '50% 50%';
    hero.style.setProperty('--hero-h', `${S.header_height || 56}vh`);
    hero.classList.toggle('no-text', S.header_show_text === false);
    const logo = $('#hero-logo');
    if (S.logo_image) {
      logo.src = S.logo_image; logo.alt = S.logo_alt || S.site_title || '';
      if (S.logo_image === '/img/logo.webp') { logo.srcset = '/img/logo-800.webp 800w, /img/logo.webp 1600w'; logo.sizes = 'min(760px, 84vw)'; }
      logo.hidden = false; $('#site-title-text').hidden = true;
      $('#hero').classList.add('has-logo');
    } else {
      $('#site-title-text').textContent = S.site_title || '';
    }
    $('#site-tagline').textContent = S.tagline || '';
    const brand = $('#nav-brand');
    if (S.small_logo_image) {
      brand.textContent = '';
      brand.append(el('img', { class: 'nav-logo', src: sized(S.small_logo_image, 640), alt: S.site_title || '' }));
    } else brand.textContent = S.site_title || '';
    $('#footer-text').textContent = S.footer_text || '';

    const prog = $('#progress');
    if (S.progress_visible === false) { prog.hidden = true; return; }
    const pct = Math.max(0, Math.min(100, Number(S.progress_percent) || 0));
    $('#progress-label').textContent = S.progress_label || '';
    $('#progress-value').textContent = `${pct % 1 ? pct.toFixed(1) : pct}%`;
    const bar = $('#progress-bar');
    bar.setAttribute('aria-valuenow', pct);
    bar.setAttribute('aria-label', S.progress_label || 'Progress');
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { $('#progress-fill').style.width = `${pct}%`; io.disconnect(); }
    });
    io.observe(bar);

    // Show the brand in the nav once the header art has scrolled away.
    new IntersectionObserver(([e]) => $('#mainnav').classList.toggle('stuck', !e.isIntersecting), { rootMargin: `-${navH()}px 0px 0px 0px` })
      .observe($('#hero'));
  }

  /* ---------------- Navigation ---------------- */
  function buildNav() {
    const list = $('#nav-list');
    let openDrop = null;
    const closeDrops = () => {
      if (!openDrop) return;
      openDrop.btn.setAttribute('aria-expanded', 'false');
      openDrop.menu.classList.remove('open');
      openDrop = null;
    };

    for (const item of BOOT.menu || []) {
      const li = el('li');
      if (item.kind === 'dropdown') {
        const id = `dd-${item.id}`;
        const btn = el('button', { class: `nav-btn${item.primary ? ' primary' : ''}`, 'aria-expanded': 'false', 'aria-controls': id, 'aria-haspopup': 'true' },
          `${esc(item.label)} <span class="caret" aria-hidden="true"></span>`);
        const menu = el('ul', { class: 'dropdown', id });
        for (const c of item.children) {
          const a = el('a', { href: `#/page/${c.slug}` }, esc(c.label));
          a.addEventListener('click', () => { closeDrops(); closeMobile(); });
          const li2 = el('li'); li2.append(a); menu.append(li2);
        }
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const isOpen = openDrop && openDrop.btn === btn;
          closeDrops();
          if (!isOpen) {
            btn.setAttribute('aria-expanded', 'true'); menu.classList.add('open'); openDrop = { btn, menu };
          }
        });
        menu.addEventListener('keydown', (e) => {
          const links = [...menu.querySelectorAll('a')];
          const i = links.indexOf(document.activeElement);
          if (e.key === 'ArrowDown') { e.preventDefault(); links[(i + 1) % links.length].focus(); }
          if (e.key === 'ArrowUp') { e.preventDefault(); links[(i - 1 + links.length) % links.length].focus(); }
        });
        btn.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!openDrop) btn.click(); menu.querySelector('a').focus(); }
        });
        li.append(btn, menu);
      } else if (item.kind === 'gallery') {
        const btn = el('button', { class: 'nav-btn', id: 'gallery-btn', 'aria-expanded': 'false', 'aria-controls': 'gallery' },
          `${esc(item.label)} <span class="caret" aria-hidden="true"></span>`);
        btn.addEventListener('click', () => { closeMobile(); Gallery.toggle(); });
        li.append(btn);
      } else if (item.kind === 'crowdfunding') {
        if (S.crowdfunding_enabled && S.crowdfunding_url) {
          li.append(el('a', { class: 'nav-btn', href: S.crowdfunding_url, target: '_blank', rel: 'noopener' }, esc(item.label)));
        } else {
          const tipId = 'cf-tip';
          const btn = el('button', { class: 'nav-btn disabled', 'aria-disabled': 'true', 'aria-describedby': tipId }, esc(item.label));
          const tip = el('span', { class: 'nav-tip', id: tipId, role: 'tooltip' }, esc(S.crowdfunding_message || 'Not yet crowdfunding.'));
          let t;
          const show = () => { clearTimeout(t); tip.classList.add('show'); };
          const hide = () => { t = setTimeout(() => tip.classList.remove('show'), 120); };
          btn.addEventListener('mouseenter', show); btn.addEventListener('mouseleave', hide);
          btn.addEventListener('focus', show); btn.addEventListener('blur', hide);
          btn.addEventListener('click', (e) => { e.preventDefault(); show(); clearTimeout(t); t = setTimeout(() => tip.classList.remove('show'), 2600); });
          li.append(btn, tip);
        }
      } else {
        const a = el('a', { class: `nav-btn${item.support ? ' support' : ''}`, href: `#/page/${item.slug}`, 'data-slug': item.slug }, esc(item.label));
        a.addEventListener('click', closeMobile);
        li.append(a);
      }
      list.append(li);
    }

    {
      // Phones: the timeline lives here instead of beside the feed.
      const li = el('li', { class: 'tl-item' });
      const tb = el('button', { class: 'nav-btn tl-btn', type: 'button', 'aria-controls': 'timeline-drawer' },
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M8 5h8M8 12h8M8 19h8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Timeline');
      tb.addEventListener('click', () => { closeMobile(); TimelineDrawer.open(); });
      li.append(tb); list.append(li);
    }
    {
      // Into the back end: shown in the installed app (no address bar there), or whenever the author is signed in.
      const li = el('li', { class: 'studio-item' });
      li.hidden = true;
      li.append(el('a', { class: 'nav-btn studio-btn', href: '/admin/' }, 'Studio sign-in'));
      list.append(li);
    }
    {
      // Phones (and the app): choose what this device is notified about.
      const li = el('li', { class: 'notify-item' });
      const nb = el('button', { class: 'nav-btn notify-btn', type: 'button' },
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6zm0 18a2.5 2.5 0 0 1-2.45-2h4.9A2.5 2.5 0 0 1 12 21z"/></svg>Notifications');
      nb.addEventListener('click', () => { closeMobile(); Notify.open(); });
      li.append(nb); list.append(li);
    }
    {
      const li = el('li', { class: 'app-item' });
      const ab = el('button', { class: 'nav-btn app-btn', type: 'button' }, 'Get the app');
      ab.addEventListener('click', () => { closeMobile(); App.install(); });
      li.append(ab); list.append(li);
    }
    if ((BOOT.signup || {}).enabled) {
      const li = el('li');
      const fb = el('button', { class: 'nav-btn follow-btn', type: 'button' },
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm9 7.2L4.4 7H19.6L12 12.2zM4 9v8h16V9l-8 5.4L4 9z"/></svg>Follow along');
      fb.addEventListener('click', () => { closeMobile(); Follow.open(); });
      li.append(fb); list.append(li);
    }

    document.addEventListener('click', (e) => { if (openDrop && !openDrop.menu.contains(e.target)) closeDrops(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openDrop) { const b = openDrop.btn; closeDrops(); b.focus(); } });

    const toggle = $('#nav-toggle');
    function closeMobile() { list.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
    toggle.addEventListener('click', () => {
      const open = !list.classList.contains('open');
      list.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------------- Filters ---------------- */
  const FILTER_KEY = 'oldworld.filters';
  let activeTypes = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FILTER_KEY));
      if (Array.isArray(saved)) return saved.filter((t) => TYPES.includes(t));
    } catch { /* ignore */ }
    return [...TYPES];
  })();

  function buildFilters() {
    const wrap = $('#filters');
    for (const t of TYPES) {
      const id = `f-${t}`;
      const label = el('label', { class: 'chip', for: id, style: `--c: var(--${t})` });
      const input = el('input', { type: 'checkbox', id, value: t });
      input.checked = activeTypes.includes(t);
      input.addEventListener('change', () => {
        activeTypes = TYPES.filter((x) => $(`#f-${x}`).checked);
        saveFilters();
      });
      const count = BOOT.counts ? ` <span class="count" id="count-${t}">${BOOT.counts[t] || 0}</span>` : '';
      label.append(input, el('span', { class: 'box', 'aria-hidden': 'true' }), el('span', { class: 'chip-label' }, `${esc(plural(LABELS[t]))}${count}`));
      wrap.append(label);
    }
    const all = el('button', { class: 'filter-all', type: 'button' }, '<span class="long">Show everything</span><span class="short">All</span>');
    all.addEventListener('click', () => {
      activeTypes = [...TYPES];
      for (const t of TYPES) $(`#f-${t}`).checked = true;
      saveFilters();
    });
    wrap.append(all);
  }
  function saveFilters() {
    localStorage.setItem(FILTER_KEY, JSON.stringify(activeTypes));
    const feedTop = $('#feed').getBoundingClientRect().top + scrollY - navH() - 10;
    if (scrollY > feedTop) scrollTo({ top: feedTop });
    Feed.reset();
    Timeline.load();
  }

  /* ---------------- Rendering posts ---------------- */
  function youtube(id, title) {
    const wrap = el('div', { class: 'yt', role: 'button', tabindex: '0', 'aria-label': `Play video: ${title || ''}` });
    wrap.innerHTML = `<img src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy"><span class="play" aria-hidden="true"></span>`;
    const play = () => {
      wrap.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0" title="${esc(title || 'YouTube video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
      wrap.removeAttribute('role'); wrap.removeAttribute('tabindex');
    };
    wrap.addEventListener('click', play, { once: true });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } }, { once: true });
    return wrap;
  }

  function carousel(images) {
    const wrap = el('div', { class: `carousel${images.length === 1 ? ' single' : ''}` });
    const track = el('div', { class: 'car-track', tabindex: '0', 'aria-label': `${images.length} images` });
    images.forEach((img, i) => {
      const b = el('button', { class: 'car-slide', type: 'button', 'aria-label': `Open image ${i + 1} of ${images.length}` });
      b.append(responsive(el('img', { src: img.src, alt: img.alt || '', loading: 'lazy', decoding: 'async' }), '(max-width: 860px) 92vw, 640px'));
      b.addEventListener('click', () => Lightbox.open(images, i));
      track.append(b);
    });
    wrap.append(track);
    if (images.length > 1) {
      const prev = el('button', { class: 'car-btn car-prev', 'aria-label': 'Previous image', type: 'button' }, '&#8249;');
      const next = el('button', { class: 'car-btn car-next', 'aria-label': 'Next image', type: 'button' }, '&#8250;');
      const count = el('span', { class: 'car-count' }, `1 / ${images.length}`);
      const dots = el('div', { class: 'car-dots', 'aria-hidden': 'true' }, images.map(() => '<span></span>').join(''));
      const slides = () => [...track.children];
      const current = () => {
        const left = track.scrollLeft + 20;
        let idx = 0;
        slides().forEach((s, i) => { if (s.offsetLeft - track.offsetLeft <= left) idx = i; });
        if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) idx = images.length - 1;
        return idx;
      };
      const go = (dir) => {
        const target = slides()[Math.max(0, Math.min(images.length - 1, current() + dir))];
        track.scrollTo({ left: target.offsetLeft - track.offsetLeft - 18, behavior: 'smooth' });
      };
      const update = () => {
        const i = current();
        count.textContent = `${i + 1} / ${images.length}`;
        [...dots.children].forEach((d, j) => d.classList.toggle('on', j === i));
        prev.disabled = track.scrollLeft <= 2;
        next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
      };
      prev.addEventListener('click', () => go(-1));
      next.addEventListener('click', () => go(1));
      track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
      track.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      });
      wrap.append(prev, next, count);
      setTimeout(update, 50);
      track.querySelectorAll('img').forEach((im) => im.addEventListener('load', update, { once: true }));
      const frag = document.createDocumentFragment();
      frag.append(wrap, dots);
      return frag;
    }
    return wrap;
  }

  function card(p) {
    const c = el('article', { class: `card ${p.type}`, 'data-id': p.id, 'data-month': monthKey(p.published_at), 'data-date': p.published_at, style: `--c: var(--${p.type})` });
    c.innerHTML = `<div class="card-head">
      <img class="avatar" src="${esc(AVATAR)}" alt="" width="42" height="42">
      <span class="who"><b>${esc(AUTHOR)}</b><a class="permalink" href="/post/${p.id}" data-post="${p.id}"><time datetime="${p.published_at}" title="${new Date(p.published_at).toLocaleString()}">${relDate(p.published_at)}</time></a></span>
      <span class="badge">${ICONS[p.type]}${esc(LABELS[p.type])}</span></div>`;
    if (p.type === 'video') {
      if (p.title) c.append(el('h2', { class: 'card-title' }, esc(p.title)));
      if (p.body) c.append(el('p', { class: 'card-text' }, linkify(p.body)));
      const m = el('div', { class: 'media' }); m.append(youtube(p.video_id, p.title)); c.append(m);
    } else if (p.type === 'dispatch') {
      if (p.body) c.append(el('p', { class: 'card-text' }, linkify(p.body)));
      if (p.images && p.images.length) c.append(carousel(p.images));
      c.append(el('div', { class: 'card-body-end' }));
    } else {
      if (p.cover_image) {
        const a = el('a', { href: `/post/${p.id}`, 'data-post': p.id, tabindex: '-1', 'aria-hidden': 'true' });
        a.append(responsive(el('img', { class: 'article-cover', src: p.cover_image, alt: '', loading: 'lazy' }), '(max-width: 860px) 96vw, 680px'));
        c.append(a);
      }
      c.append(el('h2', { class: 'card-title' }, `<a href="/post/${p.id}" data-post="${p.id}" style="color:inherit;text-decoration:none">${esc(p.title)}</a>`));
      if (p.subtitle) c.append(el('p', { class: 'dek' }, esc(p.subtitle)));
      if (p.excerpt) c.append(el('p', { class: 'excerpt' }, esc(p.excerpt)));
      c.append(el('a', { class: 'read-more', href: `/post/${p.id}`, 'data-post': p.id }, 'Read the article &rarr;'));
      c.append(el('div', { class: 'card-body-end' }));
    }
    if (p.likes !== undefined) c.append(postCounts(p));
    if (p.edited) $('.who', c)?.append(el('span', { class: 'edited-mark', title: 'This post has been edited. The changes are listed at the bottom of the post.' }, 'edited'));
    return c;
  }

  // Preview footer: just the like and comment counts; liking, commenting and sharing happen in the opened post.
  function postCounts(p) {
    const n = (x) => Number(x) || 0;
    const likes = n(p.likes), comments = n(p.comments);
    const a = el('a', { class: 'card-counts', href: `/post/${p.id}`, 'data-post': p.id,
      'aria-label': `${likes} like${likes === 1 ? '' : 's'}, ${comments} comment${comments === 1 ? '' : 's'}. Open the post.` });
    a.innerHTML = `<span class="cc${p.liked ? ' on' : ''}">${SVG.heart}<span>${likes}</span></span>`
      + `<span class="cc">${SVG.bubble}<span>${comments} comment${comments === 1 ? '' : 's'}</span></span>`
      + '<span class="cc-open">Open post &rarr;</span>';
    return a;
  }

  // Intercept in-page post links and open them in the overlay.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-post]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    location.hash = `#/post/${a.dataset.post}`;
  });

  /* ---------------- Feed ---------------- */
  const Feed = (() => {
    const list = $('#feed-list');
    const status = $('#feed-status');
    let cursor = null, done = false, loading = false, lastMonth = null, gen = 0;
    // The feed shows 25 posts at a time; "Show more posts" adds 25 more. The timeline can jump past this.
    const PAGE = 25;
    let shown = 0, allowed = PAGE;
    const paused = () => !done && shown >= allowed;

    // Clicking anywhere on a preview opens the full post in the pop-up column. Links, buttons, images
    // (which open the image viewer), videos and text being selected are left alone.
    list.addEventListener('click', (e) => {
      const c = e.target.closest('.card[data-id]');
      if (!c || e.target.closest('a, button, iframe, video, input, textarea, .media, .car-slide')) return;
      if (String(getSelection() || '').trim()) return;
      location.hash = `#/post/${c.dataset.id}`;
    });

    function append(posts) {
      for (const p of posts) {
        const m = monthKey(p.published_at);
        if (m !== lastMonth) {
          list.append(el('div', { class: 'month-marker', 'data-month-marker': m }, esc(monthName(m))));
          lastMonth = m;
        }
        list.append(card(p));
        shown++;
      }
    }
    function setStatus() {
      if (loading) status.innerHTML = '<span class="spinner" aria-label="Loading"></span>';
      else if (paused()) {
        status.innerHTML = '<button type="button" class="act-more feed-more">Show more posts</button>';
        $('.feed-more', status).addEventListener('click', () => { allowed = shown + PAGE; more(); });
      }
      else if (!activeTypes.length) status.innerHTML = '';
      else if (done && !list.children.length) status.innerHTML = '';
      else if (done) status.textContent = 'You have reached the beginning of the chronicle.';
      else status.textContent = '';
    }
    async function more(until) {
      if (loading || done) return;
      if (!until && paused()) { setStatus(); return; }
      if (!activeTypes.length) {
        list.innerHTML = '<div class="empty">Select at least one post type above to see the feed.</div>';
        done = true; setStatus(); return;
      }
      loading = true; setStatus();
      const g = gen;
      const q = new URLSearchParams({ types: activeTypes.join(','), limit: String(Math.max(1, Math.min(10, allowed - shown))) });
      if (cursor) q.set('before', cursor);
      if (until) q.set('until', until);
      try {
        const data = await getJSON(`/api/posts?${q}`);
        if (g !== gen) return;
        append(data.posts);
        cursor = data.next; done = !data.next;
        if (until) allowed = Math.max(allowed, Math.ceil(shown / PAGE) * PAGE); // a timeline jump counts as having shown more
        if (!list.children.length) list.innerHTML = '<div class="empty">Nothing here yet. Check back soon.</div>';
      } catch (err) {
        status.textContent = 'The feed could not be loaded. Please refresh.';
        loading = false; return;
      }
      loading = false; setStatus();
      Timeline.sync();
      // Keep filling if the sentinel is still on-screen.
      requestAnimationFrame(() => { if (!done && !paused() && $('#feed-sentinel').getBoundingClientRect().top < innerHeight + 600) more(); });
    }
    function reset() {
      gen++; cursor = null; done = false; loading = false; lastMonth = null; shown = 0; allowed = PAGE;
      list.innerHTML = '';
      more();
    }
    new IntersectionObserver((entries) => { if (entries[0].isIntersecting) more(); }, { rootMargin: '600px 0px' })
      .observe($('#feed-sentinel'));

    async function jumpTo(month) {
      const find = () => [...list.querySelectorAll('[data-month-marker]')].find((m) => m.dataset.monthMarker <= month);
      let target = find();
      if (!target && !done) {
        await more(`${month}-01T00:00:00.000Z`);
        target = find();
      }
      if (!target) target = list.lastElementChild;
      if (target) {
        const filtersH = $('#filters').offsetHeight + 20;
        scrollTo({ top: target.getBoundingClientRect().top + scrollY - navH() - filtersH - 10 });
      }
    }
    return { reset, more, jumpTo };
  })();

  /* ---------------- Timeline scrubber (Google Photos style) ---------------- */
  const Timeline = (() => {
    const box = $('#timeline');
    const rail = $('#tl-rail');
    const thumb = $('#tl-thumb');
    const thumbLabel = $('#tl-thumb-label');
    const hover = $('#tl-hover');
    const ghost = el('div', { class: 'tl-ghost', 'aria-hidden': 'true' });
    hover.after(ghost);
    let segs = []; // { month, count, y0, y1 }
    let req = 0;
    // The timeline follows whichever feed is showing: the Update Feed's posts, or the Community feed.
    const SOURCES = {
      feed: { sel: '#feed-list .card', url: () => (activeTypes.length ? `/api/timeline?types=${activeTypes.join(',')}` : null), jump: (m) => Feed.jumpTo(m) },
      community: { sel: '#community-view .community-item[data-month]', url: () => '/api/community/timeline', jump: (m) => CommunityView.jumpTo(m) },
    };
    let mode = 'feed';
    const src = () => SOURCES[mode];
    function setMode(m) { if (m === mode || !SOURCES[m]) return; mode = m; load(); }
    const jump = (m) => src().jump(m);

    function monthsBetween(newest, oldest) {
      const out = [];
      let [y, m] = newest.split('-').map(Number);
      const [oy, om] = oldest.split('-').map(Number);
      while (y > oy || (y === oy && m >= om)) {
        out.push(`${y}-${String(m).padStart(2, '0')}`);
        m--; if (m === 0) { m = 12; y--; }
        if (out.length > 600) break;
      }
      return out;
    }

    async function load() {
      const r = ++req;
      const url = src().url();
      if (!url) { segs = []; layout(); return; }
      const data = await getJSON(url).catch(() => []);
      if (r !== req) return;
      const counts = Object.fromEntries(data.map((d) => [d.month, d.count]));
      const months = data.length ? monthsBetween(data[0].month, data[data.length - 1].month) : [];
      segs = months.map((m) => ({ month: m, count: counts[m] || 0 }));
      layout();
    }

    function layout() {
      rail.innerHTML = '';
      box.parentElement.hidden = !segs.length;
      if (!segs.length) return;
      const H = box.clientHeight;
      const weight = (c) => (c ? 1 + Math.log2(1 + c) : 0.3);
      const total = segs.reduce((s, x) => s + weight(x.count), 0);
      let y = 0;
      for (const s of segs) { s.y0 = y; y += (weight(s.count) / total) * H; s.y1 = y; }
      let lastLabelY = -99;
      let lastYear = null;
      for (const s of segs) {
        const year = s.month.slice(0, 4);
        if (year !== lastYear) {
          lastYear = year;
          const ly = Math.max(8, s.y0 + 6);
          if (ly - lastLabelY > 20) {
            rail.append(el('span', { class: 'tl-year', style: `top:${ly}px` }, year));
            lastLabelY = ly;
            if (s.count) rail.append(el('span', { class: `tl-month${s.count > 4 ? ' dense' : ''}`, style: `top:${(s.y0 + s.y1) / 2}px` }));
            continue;
          }
        }
        if (!s.count) continue;
        const mid = (s.y0 + s.y1) / 2;
        rail.append(el('span', { class: `tl-month${s.count > 4 ? ' dense' : ''}`, style: `top:${mid}px` }));
        if (s.y1 - s.y0 > 22 && mid - lastLabelY > 18) {
          rail.append(el('span', { class: 'tl-mlabel', style: `top:${mid}px` }, esc(monthName(s.month, 'short').split(' ')[0])));
          lastLabelY = mid;
        }
      }
      sync();
    }

    // Moves the position marker. Its month tag drops below any year label it would otherwise cover.
    function placeThumb(y) {
      thumb.style.top = `${y}px`;
      let off = -12;
      for (const yl of rail.querySelectorAll('.tl-year')) {
        const ly = parseFloat(yl.style.top);
        if (Math.abs(y + off + 11 - ly) < 24) off = ly - y + 14;
      }
      thumbLabel.style.top = `${off}px`;
    }

    const segAt = (y) => segs.find((s) => y < s.y1) || segs[segs.length - 1];

    // Position the thumb against whatever post is at the top of the viewport.
    function sync() {
      if (!segs.length) return;
      const line = navH() + 90;
      const cards = document.querySelectorAll(src().sel);
      let cur = null;
      for (const c of cards) { if (c.getBoundingClientRect().bottom > line) { cur = c; break; } }
      if (!cur) { placeThumb(0); return; }
      const m = cur.dataset.month;
      const s = segs.find((x) => x.month === m);
      if (!s) return;
      const same = [...document.querySelectorAll(src().sel)].filter((c) => c.dataset.month === m);
      const frac = same.length > 1 ? same.indexOf(cur) / Math.max(s.count, same.length) : 0;
      placeThumb(s.y0 + frac * (s.y1 - s.y0) + 2);
      thumbLabel.textContent = monthName(m, 'short');
    }

    // While scrolling (or dragging the timeline) it is "active"; on phones it is only visible then.
    let scrollTimer;
    const settle = (ms) => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => { if (dragging) return; box.classList.remove('scrolling'); box.parentElement.classList.remove('active'); }, ms);
    };
    addEventListener('scroll', () => {
      requestAnimationFrame(sync);
      box.classList.add('scrolling');
      box.parentElement.classList.add('active');
      settle(1300);
    }, { passive: true });
    addEventListener('resize', () => layout());

    const yFrom = (e) => Math.max(0, Math.min(box.clientHeight - 1, e.clientY - box.getBoundingClientRect().top));
    function showHover(y) {
      const s = segAt(y);
      if (!s) return;
      // The month box sits just below the year label at the top; a small ring marks the spot on the rail.
      const yl = rail.querySelector('.tl-year');
      hover.style.top = `${(yl ? parseFloat(yl.style.top) : 8) + 34}px`;
      ghost.style.top = `${y}px`;
      hover.textContent = `${monthName(s.month)}${s.count ? ` · ${s.count}` : ''}`;
    }
    let dragging = false;
    box.addEventListener('pointermove', (e) => {
      const y = yFrom(e);
      showHover(y);
      if (dragging) placeThumb(y);
    });
    box.addEventListener('pointerdown', (e) => {
      dragging = true; box.setPointerCapture(e.pointerId); box.classList.add('dragging');
      box.parentElement.classList.add('active');
      const y = yFrom(e); showHover(y); placeThumb(y);
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false; box.classList.remove('dragging');
      settle(1500);
      const s = segAt(yFrom(e));
      if (s) jump(s.month);
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', () => { dragging = false; box.classList.remove('dragging'); settle(1000); });

    // Keyboard access: the timeline is a slider over months.
    box.tabIndex = 0;
    box.setAttribute('role', 'slider');
    box.setAttribute('aria-label', 'Jump to a month');
    box.addEventListener('keydown', (e) => {
      const cur = document.querySelector(src().sel);
      if (!segs.length || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const active = segs.filter((s) => s.count);
      const thumbY = parseFloat(thumb.style.top) || 0;
      let i = active.findIndex((s) => thumbY < s.y1);
      if (i < 0) i = active.length - 1;
      if (e.key === 'ArrowDown') i = Math.min(active.length - 1, i + 1);
      if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
      if (e.key === 'Home') i = 0;
      if (e.key === 'End') i = active.length - 1;
      box.setAttribute('aria-valuetext', monthName(active[i].month));
      jump(active[i].month);
      void cur;
    });

    // The month of the post at the top of the screen.
    function currentMonth() {
      const line = navH() + 90;
      for (const c of document.querySelectorAll(src().sel)) if (c.getBoundingClientRect().bottom > line) return c.dataset.month;
      return null;
    }

    return { load, sync, segments: () => segs, currentMonth, setMode, jump };
  })();

  /* ---------- Phone timeline: a dark drawer that slides in from the right, opened from the menu ---------- */
  const TimelineDrawer = (() => {
    let drawer = null, backdrop = null, list = null, hideTimer = null;
    function build() {
      backdrop = el('div', { class: 'tld-backdrop' });
      backdrop.hidden = true;
      drawer = el('aside', { class: 'tld', id: 'timeline-drawer', 'aria-label': 'Timeline', 'aria-hidden': 'true' });
      drawer.innerHTML = '<div class="tld-head"><h2>Timeline</h2><button class="tld-close" type="button" aria-label="Close the timeline">&times;</button></div><div class="tld-list"></div>';
      drawer.hidden = true;
      list = $('.tld-list', drawer);
      document.body.append(backdrop, drawer);
      backdrop.addEventListener('click', close);
      $('.tld-close', drawer).addEventListener('click', close);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(); });
      // Swipe right to close.
      let x0 = null, y0 = 0, dx = 0;
      drawer.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; }, { passive: true });
      drawer.addEventListener('touchmove', (e) => {
        if (x0 === null) return;
        dx = e.touches[0].clientX - x0;
        if (Math.abs(e.touches[0].clientY - y0) > Math.abs(dx) && dx < 30) { x0 = null; drawer.style.transform = ''; return; }
        if (dx > 0) { drawer.style.transition = 'none'; drawer.style.transform = `translateX(${dx}px)`; }
      }, { passive: true });
      drawer.addEventListener('touchend', () => {
        drawer.style.transition = ''; drawer.style.transform = '';
        if (x0 !== null && dx > 70) close();
        x0 = null;
      });
      list.addEventListener('click', (e) => { const b = e.target.closest('.tld-month'); if (b) pick(b.dataset.month); });
    }
    const isOpen = () => document.body.classList.contains('tld-open');
    function render() {
      const segs = Timeline.segments().filter((s) => s.count);
      const cur = Timeline.currentMonth();
      if (!segs.length) { list.innerHTML = '<p class="tld-empty">No posts yet.</p>'; return; }
      const years = [];
      for (const s of segs) {
        const y = s.month.slice(0, 4);
        if (!years.length || years[years.length - 1].y !== y) years.push({ y, months: [] });
        years[years.length - 1].months.push(s);
      }
      list.innerHTML = years.map((g) => `<section class="tld-group"><h3 class="tld-year">${g.y}</h3><div class="tld-months">${g.months.map((s) =>
        `<button type="button" class="tld-month${s.month === cur ? ' current' : ''}" data-month="${s.month}"${s.month === cur ? ' aria-current="true"' : ''}>
          <span>${esc(monthName(s.month).split(' ')[0])}</span><span class="n">${s.count} post${s.count === 1 ? '' : 's'}</span></button>`).join('')}</div></section>`).join('');
    }
    function open() {
      if (!drawer) build();
      clearTimeout(hideTimer);
      render();
      backdrop.hidden = false; drawer.hidden = false;
      drawer.setAttribute('aria-hidden', 'false');
      requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('tld-open')));
      const cur = $('.tld-month.current', list) || $('.tld-month', list);
      if (cur) { cur.scrollIntoView({ block: 'center' }); setTimeout(() => cur.focus({ preventScroll: true }), 330); }
    }
    function close() {
      if (!drawer || !isOpen()) return;
      document.body.classList.remove('tld-open');
      drawer.setAttribute('aria-hidden', 'true');
      hideTimer = setTimeout(() => { backdrop.hidden = true; drawer.hidden = true; }, 340);
    }
    function pick(month) {
      close();
      Timeline.jump(month);
    }
    return { open, close };
  })();

  /* ---------------- Lightbox ---------------- */
  const Lightbox = (() => {
    // Full-screen viewer: every image sits side by side in a strip that follows the finger and snaps into
    // place (like the Page Art gallery). Images are screen-sized, and the neighbours load ahead of time.
    const box = $('#lightbox');
    const track = $('#lb-track');
    const count = $('#lb-count');
    const prev = $('.lb-prev', box), next = $('.lb-next', box);
    let list = [], i = 0, prevFocus = null;
    const width = () => track.clientWidth || innerWidth;
    function warm(k) { // load the images around the current one
      [k - 1, k, k + 1, k + 2].forEach((n) => { const im = track.children[n] && $('img', track.children[n]); if (im) im.loading = 'eager'; });
    }
    function update() {
      const k = Math.max(0, Math.min(list.length - 1, Math.round(track.scrollLeft / width())));
      if (k !== i) { i = k; warm(i); }
      count.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
      prev.disabled = i === 0; next.disabled = i === list.length - 1;
    }
    function go(k, smooth = true) {
      k = Math.max(0, Math.min(list.length - 1, k));
      track.scrollTo({ left: k * width(), behavior: smooth ? 'smooth' : 'instant' });
    }
    function open(images, idx) {
      list = images; i = idx; prevFocus = document.activeElement;
      track.innerHTML = '';
      list.forEach((im, n) => {
        const slide = el('figure', { class: 'lb-slide' });
        const img = el('img', { src: im.src, alt: im.alt || '', decoding: 'async', loading: Math.abs(n - idx) <= 1 ? 'eager' : 'lazy', draggable: 'false' });
        slide.append(responsive(img, '100vw'));
        if (im.alt) slide.append(el('figcaption', {}, esc(im.alt)));
        track.append(slide);
      });
      prev.hidden = next.hidden = list.length < 2;
      box.hidden = false;
      document.body.classList.add('locked');
      go(idx, false);
      requestAnimationFrame(() => { go(idx, false); update(); });
      $('.lb-close', box).focus();
    }
    function close() {
      box.hidden = true;
      track.innerHTML = '';
      if (!$('#panel').hidden) return;
      document.body.classList.remove('locked');
      prevFocus && prevFocus.focus();
    }
    track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
    addEventListener('resize', () => { if (!box.hidden) go(i, false); });
    $('.lb-close', box).addEventListener('click', close);
    prev.addEventListener('click', () => go(i - 1));
    next.addEventListener('click', () => go(i + 1));
    // Tapping the dark area around an image closes the viewer.
    track.addEventListener('click', (e) => { if (!e.target.closest('img, figcaption')) close(); });
    document.addEventListener('keydown', (e) => {
      if (box.hidden) return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    }, true);
    return { open };
  })();

  /* ---------------- Panels (menu pages and full posts) ---------------- */
  const Panel = (() => {
    const panel = $('#panel');
    const body = $('#panel-body');
    const backdrop = $('#panel-backdrop');
    let prevFocus = null;

    function open(wide) {
      if (panel.hidden) prevFocus = document.activeElement;
      // Bring the menu to the top so the column opens over the feed with the menu still in reach.
      const navTop = $('#mainnav').offsetTop;
      // Make sure the page is tall enough for the menu to reach the top, even when the feed is short.
      document.documentElement.style.minHeight = `${navTop + innerHeight + 2}px`;
      if (scrollY < navTop) scrollTo({ top: navTop });
      panel.classList.toggle('wide', !!wide);
      panel.hidden = false; backdrop.hidden = false;
      document.body.classList.add('locked');
      body.scrollTop = 0;
      $('#panel-close').focus({ preventScroll: true });
    }
    // How far down an article the reader got (sent once, when the article is closed or the page is left).
    let reading = null;
    function measureRead() {
      if (!reading) return;
      const rich = $('.rich', body);
      if (!rich) return;
      const r = rich.getBoundingClientRect(), b = body.getBoundingClientRect();
      const pct = Math.max(0, Math.min(100, Math.round(((b.bottom - r.top) / Math.max(1, r.height)) * 100)));
      if (pct > reading.max) reading.max = pct;
    }
    function flushRead() {
      if (!reading) return;
      measureRead();
      Track.event('read', '', { post: reading.post, n: reading.max });
      reading = null;
    }
    body.addEventListener('scroll', () => requestAnimationFrame(measureRead), { passive: true });
    addEventListener('pagehide', flushRead);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushRead(); });
    function close() {
      if (panel.hidden) return;
      flushRead();
      panel.hidden = true; backdrop.hidden = true;
      document.body.classList.remove('locked');
      document.documentElement.style.minHeight = '';
      body.innerHTML = '';
      if (location.hash.startsWith('#/') || location.pathname !== '/') history.pushState(null, '', '/' + location.search);
      document.title = BOOT.baseTitle;
      prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true });
    }
    $('#panel-close').addEventListener('click', close);
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(); });
    // Keep keyboard focus inside the open panel.
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...panel.querySelectorAll('a[href], button:not([disabled]), input, textarea, select, iframe, [tabindex="0"]')].filter((x) => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });

    async function showPage(slug) {
      open(false);
      body.innerHTML = '<div class="loading">Loading…</div>';
      document.querySelectorAll('.nav-btn[data-slug]').forEach((b) => b.classList.toggle('active', b.dataset.slug === slug));
      try {
        const page = await getJSON(`/api/pages/${encodeURIComponent(slug)}`);
        const parent = (BOOT.menu || []).find((m) => m.children && m.children.some((c) => c.slug === slug));
        body.innerHTML = `${parent ? `<p class="panel-kicker">${esc(parent.label)}</p>` : `<p class="panel-kicker">${esc(S.site_title || '')}</p>`}
          <h1 class="panel-title" id="panel-title">${esc(page.title)}</h1>
          <div class="rich">${page.html}</div>`;
        body.querySelectorAll('.rich img').forEach((im) => responsive(im, '(max-width: 700px) 100vw, 640px'));
        document.title = `${page.title} — ${S.site_title}`;
        if (slug === 'support') body.append(supportOptions());
      } catch (err) {
        body.innerHTML = `<h1 class="panel-title" id="panel-title">Not found</h1><p>${esc(err.message)}</p>`;
      }
    }

    async function showPost(id, focus) {
      open(true);
      body.innerHTML = '<div class="loading">Loading…</div>';
      try {
        const p = await getJSON(`/api/posts/${encodeURIComponent(id)}`);
        document.title = `${p.title || LABELS[p.type]} — ${S.site_title}`;
        const share = `${location.origin}/post/${p.id}`;
        const meta = `<div class="panel-meta"><span>${new Date(p.published_at).toLocaleDateString(undefined, { dateStyle: 'long' })}</span>
          <a href="${share}" class="copy-link">Copy link</a></div>`;
        if (reading && reading.post !== p.id) flushRead();
        if (p.type === 'article') {
          if (!reading) reading = { post: p.id, max: 0 };
          setTimeout(measureRead, 400);
          panel.classList.add('wide');
          body.innerHTML = `<p class="panel-kicker">${esc(LABELS.article)}</p>
            <h1 class="panel-title" id="panel-title">${esc(p.title)}</h1>
            ${p.subtitle ? `<p class="panel-dek">${esc(p.subtitle)}</p>` : ''}${meta}
            ${p.cover_image ? `<img class="panel-cover" src="${esc(p.cover_image)}" alt="">` : ''}
            <div class="rich">${p.body}</div>`;
        } else {
          panel.classList.remove('wide');
          // A titled post (a video) keeps its title; otherwise the red label alone names it (the heading stays for screen readers).
          body.innerHTML = `<p class="panel-kicker">${esc(LABELS[p.type])}</p><h1 class="panel-title${p.title ? '' : ' sr'}" id="panel-title">${esc(p.title || LABELS[p.type])}</h1>${meta}`;
          const c = card({ ...p, likes: undefined, edited: false });
          c.querySelector('.card-head').remove();
          c.querySelector('.card-title')?.remove();
          body.append(c);
        }
        // Every edit made after publishing, listed openly at the end like a news article's update notes.
        if (p.edits && p.edits.length) {
          const log = el('aside', { class: 'edit-log', 'aria-label': 'Updates to this post' });
          const what = (c) => { const parts = String(c || '').split(/,\s*/).filter(Boolean); return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || ''; };
          log.innerHTML = `<h3>Updates to this post</h3><ul>${p.edits.map((e) => `<li><b>Updated <time datetime="${e.created_at}">${new Date(e.created_at).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</time>.</b>
            ${e.changes ? ` Changed the ${esc(what(e.changes))}.` : ''}${e.note ? ` <span class="edit-note">${esc(e.note)}</span>` : ''}</li>`).join('')}</ul>`;
          body.append(log);
        }
        body.append(postActions(p, { inPanel: true }));
        postComments(p, body, focus).then(() => {
          const m = typeof focus === 'string' && focus.match(/^c(\d+)$/);
          if (m) { const n = $(`#c${m[1]}`, body); if (n) { n.scrollIntoView({ block: 'center' }); n.classList.add('flash'); } }
        });
        const copy = body.querySelector('.copy-link');
        copy.addEventListener('click', async (e) => {
          e.preventDefault();
          try { await navigator.clipboard.writeText(share); copy.textContent = 'Link copied'; } catch { prompt('Copy this link', share); }
        });
        body.querySelectorAll('.rich img, .panel-cover').forEach((im) => responsive(im, '(max-width: 1000px) 100vw, 1000px'));
        body.querySelectorAll('.rich img').forEach((im, i, all) => {
          im.style.cursor = 'zoom-in';
          im.addEventListener('click', () => Lightbox.open([...all].map((x) => ({ src: x.src, alt: x.alt })), i));
        });
      } catch (err) {
        body.innerHTML = `<h1 class="panel-title" id="panel-title">Not found</h1><p>This post could not be found.</p>`;
      }
    }
    async function showThread(id) {
      open(false);
      body.innerHTML = '<div class="loading">Loading…</div>';
      try {
        const data = await getJSON(`/api/comments/${encodeURIComponent(id)}/thread`);
        if (data.post_id) { location.replace(`#/post/${data.post_id}/c${id}`); return; }
        body.innerHTML = '<p class="panel-kicker">Community</p><h1 class="panel-title" id="panel-title">Conversation</h1><div class="comments"><div class="cm-list"></div></div>';
        const list = $('.cm-list', body);
        const load = async () => { const d = await getJSON(`/api/comments/${encodeURIComponent(data.root_id)}/thread`); renderThread(d.comments, list, { onChange: load, rootId: data.root_id }); };
        renderThread(data.comments, list, { onChange: load, rootId: data.root_id });
        $('.comments', body).append(commentBox({ placeholder: 'Write a reply…', button: 'Reply',
          onSubmit: async (b) => { const r = await post('/api/community', { body: b, parent_id: data.root_id }); await load(); CommunityView.reload(); return r; } }));
        document.title = `Conversation — ${S.site_title}`;
      } catch { body.innerHTML = '<h1 class="panel-title" id="panel-title">Not found</h1><p>This conversation is no longer available.</p>'; }
    }
    return { showPage, showPost, showThread, close, el: panel };
  })();

  // Support page: the shop, then an optional link to another platform (e.g. Ko-fi).
  function supportOptions() {
    const wrap = el('div', { class: 'support-options' });
    const shop = el('div', { class: 'shop-cta' });
    shop.innerHTML = `<p class="shop-label">${esc(S.shop_label || '')}</p><div class="shop-products" hidden></div>` + (S.shop_url
      ? `<a class="shop-btn" href="${esc(S.shop_url)}" target="_blank" rel="noopener">${esc(S.shop_button || 'Shop')} <span class="arrow" aria-hidden="true">&#8599;</span></a>`
      : `<span class="shop-btn disabled" aria-disabled="true">${esc(S.shop_button || 'Shop')}</span><span class="shop-soon">The shop link is coming soon.</span>`);
    shop.querySelector('a.shop-btn')?.addEventListener('click', () => Track.event('shop', `${S.shop_button || 'Shop'} button`));
    wrap.append(shop);
    if (S.shop_carousel_enabled !== false) shopCarousel(shop.querySelector('.shop-products'));
    if (S.support_external_url) {
      wrap.append(el('div', { class: 'alt-support' },
        `<a href="${esc(S.support_external_url)}" target="_blank" rel="noopener">${esc(S.support_external_label || 'Support on another platform')} &rarr;</a>`));
    }
    return wrap;
  }

  // Horizontal strip of products from the shop, pulled automatically by the server.
  async function shopCarousel(box) {
    let products = [];
    try { products = (await getJSON('/api/shop-products')).products || []; } catch { return; }
    if (!products.length) return;
    box.innerHTML = `<button class="car-btn sp-prev" type="button" aria-label="Previous products">&#8249;</button>
      <div class="sp-track" tabindex="0" aria-label="Products from the shop"></div>
      <button class="car-btn sp-next" type="button" aria-label="More products">&#8250;</button>`;
    const track = box.querySelector('.sp-track');
    products.forEach((p) => {
      const a = el('a', { class: 'sp-item', href: p.url, target: '_blank', rel: 'noopener' });
      a.addEventListener('click', () => Track.event('shop', p.title));
      const img = el('img', { src: p.image, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => a.remove(), { once: true });
      const fig = el('span', { class: 'sp-img' });
      fig.append(img);
      if (p.soldOut) fig.append(el('span', { class: 'sp-sold' }, 'Sold out'));
      const t = el('span', { class: 'sp-title' }); t.textContent = p.title;
      const pr = el('span', { class: 'sp-price' }); pr.textContent = p.price || '';
      a.append(fig, t, pr);
      track.append(a);
    });
    const prev = box.querySelector('.sp-prev');
    const next = box.querySelector('.sp-next');
    const step = () => Math.max(160, track.clientWidth * 0.8);
    const update = () => {
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
    };
    prev.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: 'smooth' }));
    next.addEventListener('click', () => track.scrollBy({ left: step(), behavior: 'smooth' }));
    track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
    track.querySelectorAll('img').forEach((im) => im.addEventListener('load', update, { once: true }));
    box.hidden = false;
    new ResizeObserver(update).observe(track);
    setTimeout(update, 50);
  }



  /* ---------------- Page gallery ("Page Art") ---------------- */
  const Gallery = (() => {
    const wrap = $('#gallery');
    const track = $('#gal-track');
    const prev = $('#gal-prev');
    const next = $('#gal-next');
    let items = null;
    wrap.inert = true;
    $('#gal-title').textContent = S.gallery_label || 'Page Art';

    const isOpen = () => wrap.classList.contains('open');
    function arrows() {
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
    }
    function render() {
      $('#gal-count').textContent = items.length ? `${items.length} ${items.length === 1 ? 'page' : 'pages'}` : '';
      track.innerHTML = '';
      if (!items.length) {
        track.append(el('div', { class: 'gal-empty' }, 'Page art will appear here soon.'));
        prev.hidden = next.hidden = true;
        return;
      }
      prev.hidden = next.hidden = false;
      const list = items.map((i) => ({ src: i.src, alt: i.caption || '' }));
      items.forEach((it, i) => {
        const fig = el('figure', { class: 'gal-item' });
        const b = el('button', { type: 'button', 'aria-label': `Open page ${i + 1}${it.caption ? `: ${it.caption}` : ''} full screen` });
        b.append(responsive(el('img', { src: it.src, alt: it.caption || `Page art ${i + 1}`, loading: i < 3 ? 'eager' : 'lazy', decoding: 'async' }), '(max-width: 860px) 75vw, 1100px'));
        b.addEventListener('click', () => { Track.event('gallery', it.caption || `Page ${i + 1}`); Lightbox.open(list, i); });
        fig.append(b);
        if (it.caption) fig.append(el('figcaption', {}, esc(it.caption)));
        track.append(fig);
        b.querySelector('img').addEventListener('load', arrows, { once: true });
      });
      arrows();
    }
    async function open() {
      const target = wrap.offsetTop - navH();
      if (!items) {
        try { items = await getJSON('/api/gallery'); } catch { items = []; }
        render();
      }
      wrap.classList.add('open'); wrap.inert = false; wrap.setAttribute('aria-hidden', 'false');
      document.body.classList.add('gallery-is-open');
      $('#gallery-btn')?.classList.add('gallery-open');
      $('#gallery-btn')?.setAttribute('aria-expanded', 'true');
      scrollTo({ top: target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      setTimeout(arrows, 750);
    }
    function close() {
      wrap.classList.remove('open'); wrap.inert = true; wrap.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('gallery-is-open');
      $('#gallery-btn')?.classList.remove('gallery-open');
      $('#gallery-btn')?.setAttribute('aria-expanded', 'false');
    }
    const step = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.8, behavior: 'smooth' });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    track.addEventListener('scroll', () => requestAnimationFrame(arrows), { passive: true });
    track.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    });
    $('#gal-close').addEventListener('click', () => { close(); $('#gallery-btn')?.focus(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen() && $('#panel').hidden && $('#lightbox').hidden) close();
    });
    // Vertical mouse wheel scrolls the strip sideways while the pointer is over it.
    track.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
        const atStart = track.scrollLeft <= 0 && e.deltaY < 0;
        const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1 && e.deltaY > 0;
        if (!atStart && !atEnd) { e.preventDefault(); track.scrollLeft += e.deltaY; }
      }
    }, { passive: false });
    return { open, close, toggle: () => (isOpen() ? close() : open()) };
  })();

  /* ---------------- Composer (only when signed in) ---------------- */
  const Composer = (() => {
    const MAX = 300;
    const MAX_IMAGES = 12;
    const ICON_IMG = '<svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v9.6l4.3-4.3a1 1 0 0 1 1.4 0l3.3 3.3 2.3-2.3a1 1 0 0 1 1.4 0L20 15.6V6H4zm11 4a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/></svg>';
    const ICON_VID = '<svg viewBox="0 0 24 24"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3L10 15z"/></svg>';
    const ICON_X = '<svg viewBox="0 0 24 24"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z"/></svg>';
    let images = [];
    let videoMode = false;
    let root;

    function youtubeId(url) {
      const s = String(url || '').trim();
      if (/^[\w-]{11}$/.test(s)) return s;
      try {
        const u = new URL(s);
        const host = u.hostname.replace(/^www\.|^m\./, '');
        if (host === 'youtu.be') return u.pathname.slice(1, 12);
        if (/youtube(-nocookie)?\.com$/.test(host)) {
          if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11);
          const m = u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
          if (m) return m[1];
        }
      } catch { /* not a URL */ }
      return '';
    }

    function mount() {
      root = el('div', { class: 'composer' });
      root.innerHTML = `
        <div class="cmp-main">
          <a class="cmp-avatar" href="/admin" title="Signed in — open the admin"><img src="${esc(AVATAR)}" alt="Open the admin"></a>
          <div>
            <textarea class="cmp-text" rows="2" aria-label="New post"></textarea>
            <div class="cmp-video" hidden>
              <input class="cmp-url" type="url" placeholder="Paste a YouTube link" aria-label="YouTube link">
              <input class="cmp-title" maxlength="300" placeholder="Video title" aria-label="Video title">
              <div class="cmp-yt">Paste a link to see the video here</div>
            </div>
            <div class="cmp-media" hidden></div>
            <div class="cmp-x" hidden>
              <input class="cmp-x-url" type="url" placeholder="Paste the link to one of your posts on X" aria-label="Link to a post on X">
              <button type="button" class="cmp-x-go">Import</button>
            </div>
          </div>
        </div>
        <div class="cmp-bar">
          <button type="button" class="cmp-tool" data-act="image" title="Add images (up to ${MAX_IMAGES})" aria-label="Add images">${ICON_IMG}</button>
          <button type="button" class="cmp-tool" data-act="video" title="Post a YouTube video" aria-label="Post a YouTube video" aria-pressed="false">${ICON_VID}</button>
          <button type="button" class="cmp-tool" data-act="x" title="Import a post from X" aria-label="Import a post from X" aria-pressed="false">${ICON_X}</button>
          <span class="cmp-hint"></span>
          <div class="cmp-ring" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="12" fill="none" stroke="#dcd8cb" stroke-width="3"/><circle class="arc" cx="15" cy="15" r="12" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="75.4" stroke-dashoffset="75.4"/></svg><span></span></div>
          <button type="button" class="cmp-post" disabled>Post</button>
        </div>
        <div class="cmp-msg" role="alert"></div>
        <input type="file" accept="image/*" multiple hidden>`;
      $('#composer-slot').append(root);

      const text = $('.cmp-text', root);
      const file = $('input[type=file]', root);
      text.addEventListener('input', () => { grow(); update(); });
      $('[data-act=image]', root).addEventListener('click', () => file.click());
      file.addEventListener('change', () => { add(file.files); file.value = ''; });
      $('[data-act=video]', root).addEventListener('click', () => setVideo(!videoMode));
      const xRow = $('.cmp-x', root), xBtn = $('[data-act=x]', root), xGo = $('.cmp-x-go', root), xUrl = $('.cmp-x-url', root);
      xBtn.addEventListener('click', () => { xRow.hidden = !xRow.hidden; xBtn.classList.toggle('on', !xRow.hidden); xBtn.setAttribute('aria-pressed', String(!xRow.hidden)); if (!xRow.hidden) xUrl.focus(); });
      const doImport = async () => {
        const url = xUrl.value.trim();
        if (!url) { xUrl.focus(); return; }
        xGo.disabled = true; xGo.textContent = 'Importing…'; message('');
        try {
          const r = await post('/admin/api/import-x', { url });
          if (videoMode) setVideo(false);
          const t = $('.cmp-text', root);
          if (r.text && (!t.value.trim() || confirm('Replace the current text with the text from X?'))) t.value = r.text;
          const room = MAX_IMAGES - images.length;
          images.push(...r.images.slice(0, room).map((i) => ({ src: i.src })));
          renderMedia(); grow(); update();
          xUrl.value = ''; xRow.hidden = true; xBtn.classList.remove('on');
          const notes = [...(r.notes || [])];
          if ([...t.value.trim()].length > MAX) notes.push(`The text is over ${MAX} characters: trim it before posting, or make it an Article in the admin.`);
          if (notes.length) message(notes.join(' '));
          t.focus();
        } catch (err) { message(err.message); }
        xGo.disabled = false; xGo.textContent = 'Import';
      };
      xGo.addEventListener('click', doImport);
      xUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doImport(); } });
      $('.cmp-url', root).addEventListener('input', () => { preview(); update(); });
      $('.cmp-title', root).addEventListener('input', update);
      $('.cmp-post', root).addEventListener('click', submit);
      text.addEventListener('paste', (e) => {
        if (e.clipboardData?.files?.length && !videoMode) { e.preventDefault(); add(e.clipboardData.files); }
      });
      text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); });
      root.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files') && !videoMode) { e.preventDefault(); root.classList.add('cmp-dropping'); } });
      root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('cmp-dropping'); });
      root.addEventListener('drop', (e) => {
        root.classList.remove('cmp-dropping');
        if (e.dataTransfer.files.length && !videoMode) { e.preventDefault(); add(e.dataTransfer.files); }
      });
      update();
    }

    function grow() { const t = $('.cmp-text', root); t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

    function setVideo(on) {
      videoMode = on;
      $('.cmp-video', root).hidden = !on;
      const vb = $('[data-act=video]', root);
      vb.classList.toggle('on', on); vb.setAttribute('aria-pressed', String(on));
      if (on) $('.cmp-url', root).focus(); else $('.cmp-text', root).focus();
      update();
    }

    function preview() {
      const id = youtubeId($('.cmp-url', root).value);
      const box = $('.cmp-yt', root);
      box.innerHTML = id ? `<img src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="Video thumbnail">`
        : ($('.cmp-url', root).value.trim() ? 'That does not look like a YouTube link.' : 'Paste a link to see the video here');
    }

    function renderMedia() {
      const media = $('.cmp-media', root);
      media.hidden = !images.length;
      media.innerHTML = '';
      let dragIdx = null;
      images.forEach((img, i) => {
        const t = el('div', { class: `cmp-thumb${img.uploading ? ' uploading' : ''}`, draggable: img.uploading ? 'false' : 'true' });
        t.innerHTML = `<img src="${esc(img.src)}" alt=""><button type="button" aria-label="Remove image ${i + 1}">&times;</button>`;
        $('button', t).addEventListener('click', () => { images.splice(i, 1); renderMedia(); update(); });
        t.addEventListener('dragstart', (e) => { dragIdx = i; e.dataTransfer.effectAllowed = 'move'; });
        t.addEventListener('dragover', (e) => { if (dragIdx !== null) { e.preventDefault(); e.stopPropagation(); t.classList.add('over'); } });
        t.addEventListener('dragleave', () => t.classList.remove('over'));
        t.addEventListener('drop', (e) => {
          if (dragIdx === null) return;
          e.preventDefault(); e.stopPropagation();
          const [moved] = images.splice(dragIdx, 1); images.splice(i, 0, moved); dragIdx = null;
          renderMedia();
        });
        media.append(t);
      });
    }

    async function add(fileList) {
      const room = MAX_IMAGES - images.length;
      const list = [...fileList].filter((f) => f.type.startsWith('image/')).slice(0, room);
      if (fileList.length > room) message(`Up to ${MAX_IMAGES} images per post.`);
      if (!list.length) return;
      const temps = list.map((f) => ({ src: URL.createObjectURL(f), uploading: true }));
      images.push(...temps); renderMedia(); update();
      try {
        const fd = new FormData();
        list.forEach((f) => fd.append('files', f));
        const r = await fetch('/admin/api/upload', { method: 'POST', body: fd });
        const data = await r.json().catch(() => ({}));
        if (r.status === 401) throw new Error('Your sign-in has expired. Sign in again at /admin.');
        if (!r.ok || !data.files?.length) throw new Error(data.error || 'Those images could not be uploaded.');
        temps.forEach((t, i) => { URL.revokeObjectURL(t.src); t.src = data.files[i].src; delete t.uploading; });
      } catch (err) {
        images = images.filter((x) => !temps.includes(x));
        message(err.message);
      }
      renderMedia(); update();
    }

    function message(m) { $('.cmp-msg', root).textContent = m; }

    function update() {
      const text = $('.cmp-text', root).value;
      const len = [...text.trim()].length;
      const ring = $('.cmp-ring', root);
      const uploading = images.some((i) => i.uploading);
      $('.cmp-text', root).placeholder = videoMode ? 'Say something about this video (optional)' : "What's happening in the workshop?";
      $('[data-act=image]', root).disabled = videoMode || images.length >= MAX_IMAGES;
      $('[data-act=video]', root).disabled = images.length > 0;
      $('.cmp-media', root).hidden = videoMode || !images.length;
      ring.hidden = videoMode;
      const left = MAX - len;
      const arc = $('.arc', ring);
      arc.setAttribute('stroke-dashoffset', String(75.4 * (1 - Math.min(len / MAX, 1))));
      arc.setAttribute('stroke', left < 0 ? 'var(--poppy)' : left <= 20 ? 'var(--marigold)' : 'var(--dispatch)');
      ring.classList.toggle('warn', left <= 20 && left >= 0);
      ring.classList.toggle('over', left < 0);
      $('span', ring).textContent = left <= 20 ? String(left) : '';
      $('.cmp-hint', root).textContent = !videoMode && images.length ? `${images.length} / ${MAX_IMAGES} images` : '';
      let ok;
      if (videoMode) ok = !!youtubeId($('.cmp-url', root).value) && !!$('.cmp-title', root).value.trim();
      else ok = (len > 0 || images.length > 0) && left >= 0 && !uploading;
      $('.cmp-post', root).disabled = !ok;
    }

    async function submit() {
      const btn = $('.cmp-post', root);
      if (btn.disabled) return;
      const body = $('.cmp-text', root).value.trim();
      const payload = videoMode
        ? { type: 'video', video_url: $('.cmp-url', root).value.trim(), title: $('.cmp-title', root).value.trim(), body, status: 'published' }
        : { type: 'dispatch', body, images: images.map((i) => ({ src: i.src, alt: '' })), status: 'published' };
      btn.disabled = true; btn.textContent = 'Posting…'; message('');
      try {
        const r = await fetch('/admin/api/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await r.json().catch(() => ({}));
        if (r.status === 401) throw new Error('Your sign-in has expired. Sign in again at /admin.');
        if (!r.ok) throw new Error(data.error || 'The post could not be published.');
        // Reset
        $('.cmp-text', root).value = ''; $('.cmp-url', root).value = ''; $('.cmp-title', root).value = '';
        images = []; renderMedia(); preview(); grow();
        if (videoMode) setVideo(false);
        if (BOOT.counts) { BOOT.counts[payload.type] = (BOOT.counts[payload.type] || 0) + 1; const c = $(`#count-${payload.type}`); if (c) c.textContent = BOOT.counts[payload.type]; }
        if (!activeTypes.includes(payload.type)) { $(`#f-${payload.type}`).checked = true; activeTypes = TYPES.filter((x) => $(`#f-${x}`).checked); localStorage.setItem(FILTER_KEY, JSON.stringify(activeTypes)); }
        Feed.reset(); Timeline.load();
      } catch (err) { message(err.message); }
      btn.textContent = 'Post';
      update();
    }

    return { mount };
  })();

  /* ---------------- Follow along (email sign-up) ---------------- */
  const Follow = (() => {
    const SU = BOOT.signup || {};
    const KEY = 'oldworld.follow';
    let card = null;
    let tsToken = '';
    const state = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
    const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));

    function build() {
      card = el('aside', { class: 'follow', id: 'follow', role: 'dialog', 'aria-labelledby': 'follow-title', hidden: true });
      const opt = (name, label, checked) => `<label class="follow-opt"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
      card.innerHTML = `<button class="follow-close" type="button" aria-label="Close">&times;</button>
        <p class="follow-note" hidden></p>
        <h2 id="follow-title">${esc(S.signup_title || 'Sign up to follow along')}</h2>
        <p class="follow-text">${esc(S.signup_text || '')}</p>
        <form class="follow-form" novalidate>
          <label class="sr" for="follow-email">Email address</label>
          <input id="follow-email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="Your email address">
          <fieldset><legend>Email me</legend>
            ${opt('daily', 'Any day a new post is made', false)}
            ${opt('weekly', 'Weekly update', true)}
            ${opt('book', 'Only when the book is ready', false)}
          </fieldset>
          <div class="follow-hp" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>
          <div class="follow-ts"></div>
          <button class="follow-submit" type="submit">Follow along</button>
          <p class="follow-msg" role="status"></p>
          <p class="follow-fine">We'll send one email to confirm. Unsubscribe anytime. <a href="#/page/privacy">Privacy</a></p>
          <p class="follow-fine">Already following? <a href="#" class="follow-to-signin">Sign in</a></p>
        </form>
        <form class="follow-signin" novalidate hidden>
          <p class="follow-text">Enter the email you follow with and we'll send you a link to sign in. No password needed.</p>
          <label class="sr" for="follow-signin-email">Email address</label>
          <input id="follow-signin-email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="Your email address">
          <div class="follow-hp" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>
          <button class="follow-submit" type="submit">Email me a sign-in link</button>
          <p class="follow-msg" role="status"></p>
          <p class="follow-fine">New here? <a href="#" class="follow-to-signup">Sign up to follow along</a></p>
        </form>
        <div class="follow-signin-done" hidden>
          <p class="follow-done-title">Check your inbox</p>
          <p>If that address is following Old World, a sign-in link is on its way. It works for 60 minutes.</p>
        </div>
        <div class="follow-done" hidden>
          <p class="follow-done-title">Almost there</p>
          <p>Check your inbox for an email from Old World and click the button inside to confirm. If it's not there in a few minutes, look in your spam or promotions folder.</p>
        </div>`;
      document.body.append(card);
      const form = $('.follow-form', card);
      const boxes = { daily: form.daily, weekly: form.weekly, book: form.book };
      // "Only when the book is ready" can't be combined with the others.
      boxes.book.addEventListener('change', () => { if (boxes.book.checked) { boxes.daily.checked = false; boxes.weekly.checked = false; } });
      [boxes.daily, boxes.weekly].forEach((b) => b.addEventListener('change', () => { if (b.checked) boxes.book.checked = false; }));
      $('.follow-close', card).addEventListener('click', () => close(true));
      $('a[href="#/page/privacy"]', card).addEventListener('click', () => close(false));
      card.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(true); });
      form.addEventListener('submit', submit);
      const sform = $('.follow-signin', card);
      sform.addEventListener('submit', submitSignin);
      $('.follow-to-signin', card).addEventListener('click', (e) => { e.preventDefault(); mode('signin'); });
      $('.follow-to-signup', card).addEventListener('click', (e) => { e.preventDefault(); mode('signup'); });
    }

    function mode(m) {
      const signin = m === 'signin';
      $('.follow-form', card).hidden = signin;
      $('.follow-signin', card).hidden = !signin;
      $('#follow-title').textContent = signin ? 'Sign in' : (S.signup_title || 'Sign up to follow along');
      $(':scope > .follow-text', card).hidden = signin;
      $('.follow-done', card).hidden = true; $('.follow-signin-done', card).hidden = true;
      (signin ? $('#follow-signin-email') : $('#follow-email')).focus({ preventScroll: true });
    }

    async function submitSignin(e) {
      e.preventDefault();
      const f = e.target;
      const msg = $('.follow-msg', f);
      const btn = $('.follow-submit', f);
      msg.textContent = ''; msg.className = 'follow-msg';
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) { msg.textContent = 'Please enter your email address.'; msg.classList.add('err'); return; }
      btn.disabled = true;
      try {
        await getJSON('/api/member/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: f.email.value.trim(), website: f.website.value, turnstile: tsToken }) });
        f.hidden = true; $('.follow-signin-done', card).hidden = false;
      } catch (err) { msg.textContent = err.message; msg.classList.add('err'); }
      btn.disabled = false;
    }

    function loadTurnstile() {
      if (!SU.turnstile || tsToken === null) return;
      const holder = $('.follow-ts', card);
      if (holder.dataset.done) return;
      holder.dataset.done = '1';
      const render = () => window.turnstile.render(holder, { sitekey: SU.turnstile, theme: 'dark', callback: (t) => { tsToken = t; }, 'expired-callback': () => { tsToken = ''; } });
      if (window.turnstile) return render();
      const sc = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, defer: true });
      sc.addEventListener('load', render);
      document.head.append(sc);
    }

    let openedFrom = '';
    function open(focus = true, opts = {}) {
      if (!SU.enabled) return;
      openedFrom = opts.note ? 'Asked when commenting or liking' : focus ? 'Follow along button' : 'Automatic prompt';
      if (!card) build();
      const note = $('.follow-note', card);
      note.textContent = opts.note || ''; note.hidden = !opts.note;
      if (opts.mode) mode(opts.mode);
      card.hidden = false;
      requestAnimationFrame(() => card.classList.add('show'));
      loadTurnstile();
      if (focus && !opts.mode) $('#follow-email').focus({ preventScroll: true });
    }
    function close(dismissed) {
      if (!card) return;
      card.classList.remove('show');
      setTimeout(() => { card.hidden = true; }, 250);
      if (dismissed && !state().subscribed) save({ ...state(), dismissedAt: Date.now() });
    }

    async function submit(e) {
      e.preventDefault();
      const form = e.target;
      const msg = $('.follow-msg', card);
      const btn = $('.follow-submit', card);
      msg.textContent = ''; msg.className = 'follow-msg';
      const emailVal = form.email.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(emailVal)) { msg.textContent = 'Please enter your email address.'; msg.classList.add('err'); form.email.focus(); return; }
      if (!form.daily.checked && !form.weekly.checked && !form.book.checked) { msg.textContent = 'Choose at least one option.'; msg.classList.add('err'); return; }
      if (SU.turnstile && !tsToken) { msg.textContent = 'Please complete the check above.'; msg.classList.add('err'); return; }
      btn.disabled = true; btn.textContent = 'Signing up…';
      try {
        await getJSON('/api/subscribe', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailVal, daily: form.daily.checked, weekly: form.weekly.checked, book: form.book.checked,
            website: form.website.value, ft: SU.formToken, turnstile: tsToken,
          }),
        });
        save({ ...state(), subscribed: true });
        Track.event('follow_submit', openedFrom);
        form.hidden = true;
        $('.follow-text', card).hidden = true;
        $('.follow-done', card).hidden = false;
      } catch (err) {
        msg.textContent = err.message; msg.classList.add('err');
        if (window.turnstile && SU.turnstile) { window.turnstile.reset($('.follow-ts', card)); tsToken = ''; }
      }
      btn.disabled = false; btn.textContent = 'Follow along';
    }

    // Prompt new visitors once, after a short delay. A dismissal is respected for 30 days.
    function autoPrompt(isAdmin) {
      const st = state();
      if (!SU.enabled || S.signup_prompt_enabled === false || isAdmin || st.subscribed) return;
      if (st.dismissedAt && Date.now() - st.dismissedAt < 30 * 864e5) return;
      // Don't interrupt someone reading a column, an article or a full-size image: wait until they close it.
      const busy = () => !$('#panel').hidden || !$('#lightbox').hidden;
      const tryShow = () => {
        if (card && !card.hidden) return; // already opened from the menu
        if (state().subscribed || state().dismissedAt) return;
        if (busy()) { setTimeout(tryShow, 1500); return; }
        open(false);
      };
      setTimeout(tryShow, Math.max(3, Number(S.signup_prompt_delay) || 12) * 1000);
    }

    return { open, autoPrompt, enabled: !!SU.enabled };
  })();

  /* ---------------- Countdown (under the menu) ---------------- */
  function countdown() {
    const box = $('#countdown');
    const target = Date.parse(S.countdown_target || '');
    if (!S.countdown_enabled || isNaN(target)) return;
    $('#cd-label').textContent = S.countdown_label || '';
    const link = $('#cd-link');
    if (S.countdown_link_url) { link.href = S.countdown_link_url; link.textContent = S.countdown_link_label || 'Learn more'; link.hidden = false; }
    const pad = (n) => String(n).padStart(2, '0');
    let timer;
    const tick = () => {
      const left = target - Date.now();
      if (left <= 0) {
        clearInterval(timer);
        if (!S.countdown_done_text) { box.hidden = true; return; }
        $('#cd-label').hidden = true; $('#cd-clock').hidden = true;
        const done = $('#cd-done'); done.textContent = S.countdown_done_text; done.hidden = false;
        box.hidden = false; box.classList.add('finished');
        return;
      }
      const sec = Math.floor(left / 1000);
      $('#cd-d').textContent = Math.floor(sec / 86400);
      $('#cd-h').textContent = pad(Math.floor(sec / 3600) % 24);
      $('#cd-m').textContent = pad(Math.floor(sec / 60) % 60);
      $('#cd-s').textContent = pad(sec % 60);
      $('#cd-clock').setAttribute('aria-label', `${Math.floor(sec / 86400)} days, ${Math.floor(sec / 3600) % 24} hours and ${Math.floor(sec / 60) % 60} minutes`);
      box.hidden = false;
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  /* ---------------- Community: accounts, likes, comments, share ---------------- */
  const ME = { admin: false, member: null, comments_enabled: true, author: { name: AUTHOR, avatar: AVATAR } };
  const SVG = {
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.6 5c2 0 3.4 1.1 4.2 2.4.3.5 1.1.5 1.4 0C13 6.1 14.4 5 16.4 5 20 5 22 8.6 20.6 11.8 18.5 16.4 12 21 12 21z"/></svg>',
    bubble: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l5 5h-3.5v7h-3V8H7l5-5zM5 13h2v6h10v-6h2v8H5v-8z"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3l6 6-3 1-4 4 1 5-2 2-4-5-5 5-1-1 5-5-5-4 2-2 5 1 4-4 1-3z"/></svg>',
  };
  const post = (url, body) => getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const canAct = () => ME.admin || !!ME.member;

  // Asks visitors without an account to sign up, reopening the sign-up box even if it was closed before.
  function needAccount(msgEl, what = 'comment') {
    const text = `You must sign up to ${what}.`;
    if (msgEl) { msgEl.innerHTML = `${esc(text)} <a href="#" class="signin-inline">Already following? Sign in</a>`; msgEl.hidden = false;
      $('.signin-inline', msgEl).addEventListener('click', (e) => { e.preventDefault(); Follow.open(true, { mode: 'signin' }); }); }
    Follow.open(false, { note: text });
  }

  const COLORS = ['#7b8f74', '#8e6f74', '#6f7f93', '#9a8460', '#7d7499', '#5f8a86', '#a07563'];
  function avatarEl(c) {
    if (c.avatar) return `<img class="cm-av" src="${esc(c.avatar)}" alt="">`;
    const letter = (c.author || '?').trim().charAt(0).toUpperCase();
    return `<span class="cm-av cm-initial" style="background:${COLORS[(c.member_id || 0) % COLORS.length]}" aria-hidden="true">${esc(letter)}</span>`;
  }

  function likeButton(kind, id, count, liked, small) {
    const b = el('button', { type: 'button', class: `act like${liked ? ' on' : ''}${small ? ' small' : ''}`, 'aria-pressed': String(!!liked), 'aria-label': liked ? 'Unlike' : 'Like' },
      `${SVG.heart}<span>${count || ''}</span>`);
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!canAct()) { needAccount(null, 'like posts'); return; }
      try {
        const r = await post(kind === 'post' ? `/api/posts/${id}/like` : `/api/comments/${id}/like`);
        if (r.liked) Track.event('like', kind, kind === 'post' ? { post: id } : {});
        b.classList.toggle('on', r.liked); b.setAttribute('aria-pressed', String(r.liked)); b.setAttribute('aria-label', r.liked ? 'Unlike' : 'Like');
        $('span', b).textContent = r.likes || '';
      } catch (err) { toastMsg(err.message); }
    });
    return b;
  }

  let toastTimer;
  function toastMsg(m) {
    let t = $('#site-toast');
    if (!t) { t = el('div', { id: 'site-toast', class: 'site-toast', role: 'status' }); document.body.append(t); }
    t.textContent = m; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // Action bar under every post: like, comments, share.
  function postActions(p, { inPanel = false } = {}) {
    const bar = el('div', { class: 'card-actions' });
    bar.append(likeButton('post', p.id, p.likes, p.liked));
    const cbtn = el('button', { type: 'button', class: 'act', 'aria-label': `${p.comments || 0} comments` }, `${SVG.bubble}<span>${p.comments || ''}</span>`);
    cbtn.addEventListener('click', () => {
      if (inPanel) { const box = $('.comments .cbox textarea', Panel.el); box && box.focus(); return; }
      location.hash = `#/post/${p.id}/comments`;
    });
    const sbtn = el('button', { type: 'button', class: 'act' }, `${SVG.share}<span>Share</span>`);
    sbtn.addEventListener('click', () => Share.open(p));
    bar.append(cbtn, sbtn);
    return bar;
  }

  // A text box for writing a comment or reply. Handles "sign up first" and "choose a name first".
  function commentBox({ placeholder, button = 'Post', onSubmit, autofocus = false, compact = false }) {
    const box = el('div', { class: `cbox${compact ? ' compact' : ''}` });
    box.innerHTML = `<textarea rows="${compact ? 2 : 3}" maxlength="2000" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></textarea>
      <div class="cbox-name" hidden><label>Choose the name shown with your comments <input maxlength="40" placeholder="Your name"></label><button type="button" class="cbox-btn">Save name</button></div>
      <div class="cbox-bar"><span class="cbox-who"></span><span class="cbox-count"></span><button type="button" class="cbox-btn cbox-post" disabled>${esc(button)}</button></div>
      <p class="cbox-msg" role="status" hidden></p>`;
    const ta = $('textarea', box); const btn = $('.cbox-post', box); const msg = $('.cbox-msg', box);
    const who = $('.cbox-who', box);
    const refresh = () => {
      who.innerHTML = ME.member ? `Commenting as <b>${esc(ME.member.name || '…')}</b> · <a href="#" class="cbox-out">Sign out</a>` : ME.admin ? `Replying as <b>${esc(ME.author.name)}</b>` : '';
      $('.cbox-out', who)?.addEventListener('click', async (e) => { e.preventDefault(); await post('/api/me/signout'); location.reload(); });
      const n = [...ta.value].length;
      $('.cbox-count', box).textContent = n > 1800 ? `${2000 - n}` : '';
      btn.disabled = !ta.value.trim();
    };
    const gate = () => {
      if (!canAct()) { needAccount(msg); ta.blur(); return false; }
      if (ME.member && !ME.member.name) { $('.cbox-name', box).hidden = false; $('.cbox-name input', box).focus(); return false; }
      return true;
    };
    ta.addEventListener('focus', () => { if (!canAct()) gate(); });
    ta.addEventListener('input', refresh);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) btn.click(); });
    $('.cbox-name .cbox-btn', box).addEventListener('click', async () => {
      try {
        const r = await post('/api/me/name', { name: $('.cbox-name input', box).value });
        ME.member.name = r.name; $('.cbox-name', box).hidden = true; refresh(); ta.focus();
      } catch (err) { msg.textContent = err.message; msg.hidden = false; }
    });
    btn.addEventListener('click', async () => {
      if (!gate()) return;
      btn.disabled = true; msg.hidden = true;
      try {
        const r = await onSubmit(ta.value);
        Track.event('comment');
        ta.value = '';
        if (r && r.pending) { msg.textContent = 'Thanks! Your comment will appear once it has been approved.'; msg.hidden = false; }
      } catch (err) {
        msg.textContent = err.message; msg.hidden = false;
        if (/sign up/i.test(err.message)) needAccount(msg);
      }
      refresh();
    });
    refresh();
    if (autofocus) setTimeout(() => ta.focus(), 50);
    box.refresh = refresh;
    return box;
  }

  // One comment, with its actions.
  function commentEl(c, { context = false, onChange, replyTo } = {}) {
    const node = el('div', { class: `cm${c.pinned ? ' pinned' : ''}${c.status !== 'visible' ? ` ${c.status}` : ''}`, id: `c${c.id}`, 'data-id': c.id });
    const ctx = !context ? '' : c.post_id
      ? `<a class="cm-ctx" href="/post/${c.post_id}" data-post="${c.post_id}">On “${esc(c.post_title || LABELS[c.post_type] || 'a post')}”</a>`
      : c.parent_id ? `<span class="cm-ctx">Replying to ${esc(c.parent_author || 'a comment')}</span>` : '';
    node.innerHTML = `${avatarEl(c)}<div class="cm-main">
      <div class="cm-head"><b>${esc(c.author)}</b>${c.is_author ? '<span class="cm-badge">Author</span>' : ''}
        ${c.pinned ? `<span class="cm-pin">${SVG.pin}Pinned</span>` : ''}
        <time datetime="${c.created_at}" title="${new Date(c.created_at).toLocaleString()}">${relDate(c.created_at)}</time>
        ${c.status === 'pending' ? '<span class="cm-flag">Awaiting approval</span>' : c.status === 'hidden' ? '<span class="cm-flag">Hidden</span>' : ''}</div>
      ${ctx}<p class="cm-body">${linkify(c.body)}</p>
      ${c.author_liked && !c.is_author ? `<p class="cm-authorliked">${SVG.heart} Liked by ${esc(ME.author.name)}</p>` : ''}
      <div class="cm-actions"></div><div class="cm-replies"></div><div class="cm-replybox"></div></div>`;
    const acts = $('.cm-actions', node);
    acts.append(likeButton('comment', c.id, c.likes, c.liked, true));
    const button = (label, fn, cls = '') => { const b = el('button', { type: 'button', class: `act small ${cls}` }, label); b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); }); acts.append(b); return b; };
    if (replyTo) {
      button(`${SVG.bubble}<span>${context && c.replies ? c.replies : 'Reply'}</span>`, () => replyTo(c, node));
    }
    if (ME.admin) {
      button(c.pinned ? 'Unpin' : 'Pin', async () => { await post(`/api/comments/${c.id}/moderate`, { pinned: !c.pinned }); onChange && onChange(); });
      button(c.status === 'hidden' ? 'Show' : 'Hide', async () => { await post(`/api/comments/${c.id}/moderate`, { status: c.status === 'hidden' ? 'visible' : 'hidden' }); onChange && onChange(); });
      if (c.status === 'pending') button('Approve', async () => { await post(`/api/comments/${c.id}/moderate`, { status: 'visible' }); onChange && onChange(); });
    }
    if (c.mine || ME.admin) {
      button('Delete', async () => {
        if (!confirm('Delete this comment? Replies to it are deleted too.')) return;
        try { await getJSON(`/api/comments/${c.id}`, { method: 'DELETE' }); onChange && onChange(); } catch (err) { toastMsg(err.message); }
      }, 'danger');
    } else if (canAct()) {
      button('Report', async (b) => { await post(`/api/comments/${c.id}/report`); b.textContent = 'Reported'; b.disabled = true; toastMsg('Thanks — the author will take a look.'); }, 'quiet');
    }
    return node;
  }

  // Renders a flat list of comments as threads: top-level comments with their replies beneath.
  function renderThread(list, container, { onChange, postId = null, rootId = null }) {
    container.innerHTML = '';
    const ids = new Set(list.map((c) => c.id));
    const top = list.filter((c) => !c.parent_id || !ids.has(c.parent_id));
    const kids = (id) => list.filter((c) => c.parent_id === id);
    const descendants = (id) => kids(id).flatMap((k) => [k, ...descendants(k.id)]);
    const replyTo = (c, node) => {
      const holder = $('.cm-replybox', node.closest('.cm-top') || node);
      if (holder.firstChild) { holder.innerHTML = ''; return; }
      holder.append(commentBox({ placeholder: `Reply to ${c.author}…`, button: 'Reply', compact: true, autofocus: true,
        onSubmit: async (body) => {
          const r = postId ? await post(`/api/posts/${postId}/comments`, { body, parent_id: c.id }) : await post('/api/community', { body, parent_id: c.id });
          onChange(); return r;
        } }));
    };
    for (const c of top) {
      const node = commentEl(c, { onChange, replyTo });
      node.classList.add('cm-top');
      const replies = $('.cm-replies', node);
      for (const r of descendants(c.id)) replies.append(commentEl(r, { onChange, replyTo: (rc) => replyTo(rc, node) }));
      container.append(node);
    }
    if (!top.length) container.append(el('p', { class: 'cm-empty' }, rootId ? '' : 'No comments yet. Start the conversation.'));
  }

  // Comments section under an expanded post.
  async function postComments(p, mount, focus) {
    const sec = el('section', { class: 'comments', 'aria-label': 'Comments' });
    sec.innerHTML = '<h2 class="comments-title">Comments</h2><div class="cm-list"></div>';
    const list = $('.cm-list', sec);
    const load = async () => {
      const data = await getJSON(`/api/posts/${p.id}/comments`);
      $('.comments-title', sec).textContent = data.length ? `Comments (${data.filter((c) => c.status === 'visible').length})` : 'Comments';
      renderThread(data, list, { onChange: load, postId: p.id });
    };
    if (ME.comments_enabled || ME.admin) {
      sec.insertBefore(commentBox({ placeholder: 'Add a comment…', onSubmit: async (body) => { const r = await post(`/api/posts/${p.id}/comments`, { body }); await load(); return r; } }), list);
    } else sec.insertBefore(el('p', { class: 'cm-empty' }, 'Comments are closed.'), list);
    mount.append(sec);
    await load();
    if (focus) sec.scrollIntoView({ block: 'start' });
  }

  /* ---------- Update Feed | Community switch ---------- */
  const CommunityView = (() => {
    let built = false, next = null, loading = false, lastMonth = null;
    const wrap = el('section', { class: 'community', id: 'community-view', hidden: true, 'aria-label': 'Community' });
    function build() {
      built = true;
      wrap.innerHTML = '<div class="community-compose"></div><div class="community-list"></div><div class="community-more"><button type="button" class="act-more" hidden>Show more</button></div>';
      if (!ME.admin) {
        $('.community-compose', wrap).append(commentBox({ placeholder: S.community_prompt || 'Ask a question or make a comment',
          onSubmit: async (body) => { const r = await post('/api/community', { body }); await reload(); return r; } }));
      } else {
        $('.community-compose', wrap).append(el('p', { class: 'community-note' }, 'Everything readers write appears here. Reply, like, pin or hide from each comment.'));
      }
      $('.act-more', wrap).addEventListener('click', () => more());
    }
    async function more() {
      if (loading) return; loading = true;
      const q = next ? `?before=${encodeURIComponent(next)}` : '';
      const data = await getJSON(`/api/community${q}`).catch(() => ({ comments: [], next: null }));
      const list = $('.community-list', wrap);
      if (!next) { list.innerHTML = ''; lastMonth = null; }
      for (const c of data.comments) {
        const node = commentEl(c, { context: true, onChange: reload, replyTo: (cc) => openThread(cc) });
        node.classList.add('community-item');
        if (!c.pinned) {
          const m = monthKey(c.created_at);
          node.dataset.month = m;
          if (m !== lastMonth) { list.append(el('div', { class: 'month-marker', 'data-month-marker': m }, esc(monthName(m)))); lastMonth = m; }
        }
        node.addEventListener('click', (e) => { if (!e.target.closest('a,button,textarea,input')) openThread(c); });
        list.append(node);
      }
      if (!list.children.length) list.append(el('div', { class: 'empty' }, 'No one has posted yet. Ask the first question!'));
      next = data.next; $('.act-more', wrap).hidden = !next; loading = false;
      Timeline.sync();
    }
    // Timeline jumps: load older community posts as needed, then scroll to that month.
    async function jumpTo(month) {
      const find = () => $$('[data-month-marker]', wrap).find((m) => m.dataset.monthMarker <= month);
      let target = find();
      for (let guard = 0; !target && next && guard < 40; guard++) { await more(); target = find(); }
      if (!target) target = $$('.community-item', wrap).pop();
      if (target) scrollTo({ top: target.getBoundingClientRect().top + scrollY - navH() - 16 });
    }
    const reload = () => { next = null; return more(); };
    function openThread(c) { location.hash = c.post_id ? `#/post/${c.post_id}/c${c.id}` : `#/thread/${c.id}`; }
    function apply(view) {
      const community = view === 'community';
      if (!location.hash || location.hash === '#') Track.view(community ? '/community' : '/');
      document.body.classList.toggle('view-community', community);
      $$('.feedswitch button').forEach((b) => { const on = b.dataset.view === view; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); });
      wrap.hidden = !community;
      Timeline.setMode(community ? 'community' : 'feed');
      if (community) { if (!built) build(); return reload(); }
      return Promise.resolve();
    }
    // Switching feeds: the old feed slides out sideways, the new one slides in, and the page glides
    // to where you last were in that feed (or to the top of the feed the first time).
    let current = 'updates';
    let switching = false;
    const visibleParts = () => [...$('#feed').children].filter((n) => !n.classList.contains('feedswitch') && n.offsetParent !== null);
    async function show(view, animate = true) {
      if (view === current || switching) return;
      const feed = $('#feed');
      const navH = $('#mainnav').offsetHeight || 54;
      // Resting point for both feeds: the Update Feed | Community bar just under the menu bar.
      const restAt = () => Math.max(0, $('.feedswitch').getBoundingClientRect().top + scrollY - navH - 12);
      if (!animate) { current = view; apply(view); return; }
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { current = view; apply(view); scrollTo(0, restAt()); return; }
      switching = true;
      feed.style.minHeight = `${Math.max(feed.offsetHeight, innerHeight)}px`; // no jumps while the content changes
      const dest = restAt();
      const glide = () => new Promise((resolve) => {
        if (Math.abs(scrollY - dest) < 2) return resolve();
        const t = setTimeout(resolve, 1200);
        addEventListener('scrollend', () => { clearTimeout(t); resolve(); }, { once: true });
        scrollTo({ top: dest, behavior: 'smooth' });
      });
      const gliding = glide(); // the page glides into place while the feeds swap
      const dir = view === 'community' ? -1 : 1;
      const out = visibleParts();
      await Promise.all(out.map((n) => n.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${dir * 70}px)`, opacity: 0 }],
        { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.catch(() => {})));
      current = view;
      const loaded = apply(view);
      out.forEach((n) => n.getAnimations().forEach((a) => a.cancel()));
      visibleParts().forEach((n) => n.animate([{ transform: `translateX(${-dir * 70}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 320, easing: 'cubic-bezier(0,0,.2,1)' }));
      await Promise.all([gliding, loaded.catch(() => {})]);
      if (Math.abs(scrollY - dest) > 2) await glide(); // finish the glide if it was interrupted
      feed.style.minHeight = '';
      switching = false;
    }
    function mount() {
      const sw = el('div', { class: 'feedswitch', role: 'group', 'aria-label': 'Choose a feed' },
        '<button type="button" data-view="updates" aria-pressed="true" class="on">Update Feed</button><button type="button" data-view="community" aria-pressed="false">Community</button>');
      sw.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });
      const feed = $('#feed');
      feed.insertBefore(sw, feed.firstChild);
      $('#feed-sentinel').after(wrap);
      if (new URLSearchParams(location.search).get('community')) show('community', false);
    }
    return { mount, show, reload, jumpTo };
  })();

  /* ---------- Share: link, apps and an image of the post ---------- */
  const Share = (() => {
    let modal = null;
    function close() { if (modal) { modal.remove(); modal = null; document.body.classList.remove('locked-share'); } }
    function open(p) {
      close();
      Track.event('share', '', { post: p.id });
      const url = `${location.origin}/post/${p.id}`;
      const title = p.title || (p.body ? String(p.body).slice(0, 90) : `${LABELS[p.type]} from ${S.site_title}`);
      const enc = encodeURIComponent;
      modal = el('div', { class: 'share-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'share-title' });
      modal.innerHTML = `<div class="share-box">
        <button class="share-close" type="button" aria-label="Close">&times;</button>
        <h2 id="share-title">Share this post</h2>
        <div class="share-link"><input readonly value="${esc(url)}" aria-label="Link to this post"><button type="button" class="share-copy">Copy link</button></div>
        <div class="share-apps">
          ${navigator.share ? '<button type="button" class="share-native">Share…</button>' : ''}
          <a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(title)}">X</a>
          <a target="_blank" rel="noopener" href="https://bsky.app/intent/compose?text=${enc(`${title} ${url}`)}">Bluesky</a>
          <a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${enc(url)}">Facebook</a>
          <a href="mailto:?subject=${enc(title)}&body=${enc(url)}">Email</a>
        </div>
        <h3>Share as an image</h3>
        <div class="share-img"><p class="share-wait">Creating image…</p></div>
        <div class="share-img-actions" hidden>
          <button type="button" class="share-dl">Download image</button>
          <button type="button" class="share-cp" hidden>Copy image</button>
          <button type="button" class="share-sh" hidden>Share image…</button>
        </div></div>`;
      document.body.append(modal);
      document.body.classList.add('locked-share');
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
      modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
      $('.share-close', modal).addEventListener('click', close);
      $('.share-close', modal).focus();
      $('.share-copy', modal).addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copied'; } catch { $('.share-link input', modal).select(); }
      });
      $('.share-native', modal)?.addEventListener('click', () => navigator.share({ title, url }).catch(() => {}));
      makeImage(p, url).then((blob) => {
        if (!modal) return;
        const img = el('img', { src: URL.createObjectURL(blob), alt: 'Preview of the share image' });
        $('.share-img', modal).innerHTML = ''; $('.share-img', modal).append(img);
        $('.share-img-actions', modal).hidden = false;
        const name = `oldworld-post-${p.id}.png`;
        $('.share-dl', modal).addEventListener('click', () => { const a = el('a', { href: img.src, download: name }); document.body.append(a); a.click(); a.remove(); });
        if (navigator.clipboard && window.ClipboardItem) {
          const b = $('.share-cp', modal); b.hidden = false;
          b.addEventListener('click', async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); b.textContent = 'Copied'; } catch { b.textContent = 'Copy not allowed here'; } });
        }
        const file = new File([blob], name, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          const b = $('.share-sh', modal); b.hidden = false;
          b.addEventListener('click', () => navigator.share({ files: [file], title, text: url }).catch(() => {}));
        }
      }).catch(() => { if (modal) $('.share-img', modal).innerHTML = '<p class="share-wait">The image could not be created.</p>'; });
    }

    const loadImg = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    function wrapLines(ctx, text, width, maxLines) {
      const out = [];
      for (const para of String(text || '').split(/\n+/)) {
        let line = '';
        for (const word of para.split(/\s+/)) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > width && line) { out.push(line); line = word; } else line = test;
          if (out.length >= maxLines) break;
        }
        if (line && out.length < maxLines) out.push(line);
        if (out.length >= maxLines) break;
      }
      const all = String(text || '').replace(/\s+/g, ' ').trim();
      if (out.length === maxLines && out.join(' ').length < all.length) out[maxLines - 1] = `${out[maxLines - 1].replace(/\s+\S*$/, '')}…`;
      return out;
    }

    // Draws a branded image of the post on a canvas.
    async function makeImage(p, url) {
      await Promise.all(['400 52px "Sorts Mill Goudy"', 'italic 400 36px "Sorts Mill Goudy"'].map((f) => document.fonts.load(f).catch(() => {})));
      const W = 1080, pad = 64, inner = W - pad * 2 - 64;
      const cv = el('canvas'); cv.width = W; cv.height = 2600;
      const ctx = cv.getContext('2d');
      const css = getComputedStyle(document.documentElement);
      const v = (n, d) => css.getPropertyValue(n).trim() || d;
      const bg = v('--bg', '#141c1e'), card = v('--surface', '#1c2629'), text = v('--text', '#e9e6dc'), muted = v('--muted', '#9ba8a8');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, cv.height);
      let y = 56;
      const logo = await loadImg(S.logo_image ? (S.logo_image === '/img/logo.webp' ? '/img/logo-800.webp' : S.logo_image) : '');
      if (logo) { const h = 150, w = logo.width * (h / logo.height); ctx.drawImage(logo, (W - w) / 2, y, w, h); y += h + 40; }
      else { ctx.fillStyle = text; ctx.font = '400 64px "Sorts Mill Goudy"'; ctx.textAlign = 'center'; ctx.fillText(S.site_title || '', W / 2, y + 60); ctx.textAlign = 'left'; y += 110; }
      const cardTop = y; let cy = cardTop + 48; const x = pad + 32;
      const ops = [];
      const avatar = await loadImg(AVATAR);
      const hy = cy;
      ops.push(() => {
        const cy = hy;
        if (avatar) { ctx.save(); ctx.beginPath(); ctx.arc(x + 36, cy + 36, 36, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(avatar, x, cy, 72, 72); ctx.restore(); }
        ctx.fillStyle = text; ctx.font = '400 36px "Sorts Mill Goudy"'; ctx.fillText(AUTHOR, x + 92, cy + 32);
        ctx.fillStyle = muted; ctx.font = '400 28px "Sorts Mill Goudy"';
        ctx.fillText(new Date(p.published_at).toLocaleDateString(undefined, { dateStyle: 'long' }), x + 92, cy + 68);
        ctx.font = 'italic 400 30px "Sorts Mill Goudy"'; ctx.fillStyle = v(`--${p.type}`, muted); ctx.textAlign = 'right';
        ctx.fillText(LABELS[p.type], W - pad - 32, cy + 44); ctx.textAlign = 'left';
      });
      cy += 72 + 34;
      const block = (font, color, str, lh, max) => {
        ctx.font = font; const lines = wrapLines(ctx, str, inner, max);
        const top = cy; ops.push(() => { ctx.font = font; ctx.fillStyle = color; lines.forEach((l, i) => ctx.fillText(l, x, top + lh * (i + 0.8))); });
        cy += lines.length * lh + 14;
      };
      if (p.title) block('400 54px "Sorts Mill Goudy"', text, p.title, 62, 3);
      if (p.type === 'article' && p.subtitle) block('italic 400 36px "Sorts Mill Goudy"', muted, p.subtitle, 46, 2);
      const body = p.type === 'article' ? p.excerpt : p.body;
      if (body) block('400 36px "Sorts Mill Goudy"', text, body, 50, p.type === 'article' ? 5 : 9);
      const src = sized(p.type === 'video' ? `/img/yt/${p.video_id}.jpg` : p.type === 'article' ? p.cover_image : (p.images && p.images[0] && p.images[0].src), 1600);
      const pic = await loadImg(src);
      if (pic) {
        cy += 10;
        const w = inner, ratio = pic.height / pic.width, h = Math.min(Math.round(w * ratio), 760), top = cy;
        ops.push(() => {
          ctx.save(); const r = 18; ctx.beginPath(); ctx.roundRect(x, top, w, h, r); ctx.clip();
          const sh = Math.min(pic.height, pic.width * (h / w)); ctx.drawImage(pic, 0, (pic.height - sh) / 2, pic.width, sh, x, top, w, h); ctx.restore();
          if (p.type === 'video') { ctx.fillStyle = 'rgba(20,18,18,.75)'; ctx.beginPath(); ctx.roundRect(x + w / 2 - 60, top + h / 2 - 42, 120, 84, 18); ctx.fill();
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x + w / 2 - 16, top + h / 2 - 24); ctx.lineTo(x + w / 2 + 26, top + h / 2); ctx.lineTo(x + w / 2 - 16, top + h / 2 + 24); ctx.fill(); }
        });
        cy += h + 20;
        if (p.type === 'dispatch' && p.images.length > 1) block('400 28px "Sorts Mill Goudy"', muted, `+ ${p.images.length - 1} more image${p.images.length > 2 ? 's' : ''}`, 36, 1);
      }
      cy += 30;
      ctx.fillStyle = card; ctx.beginPath(); ctx.roundRect(pad, cardTop, W - pad * 2, cy - cardTop, 28); ctx.fill();
      ctx.strokeStyle = v('--line', '#354549'); ctx.lineWidth = 2; ctx.stroke();
      ops.forEach((f) => f());
      y = cy + 50;
      ctx.fillStyle = muted; ctx.font = '400 30px "Sorts Mill Goudy"'; ctx.textAlign = 'center';
      ctx.fillText(url.replace(/^https?:\/\//, ''), W / 2, y); ctx.textAlign = 'left';
      y += 50;
      const out = el('canvas'); out.width = W; out.height = y;
      out.getContext('2d').drawImage(cv, 0, 0);
      return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('blank'))), 'image/png'));
    }
    return { open, close };
  })();

  /* ---------------- App: add to home screen, offline support ---------------- */
  const App = (() => {
    const KEY = 'oldworld.app';
    const st = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
    const save = (v) => localStorage.setItem(KEY, JSON.stringify({ ...st(), ...v }));
    const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    const isPhone = isIOS || isAndroid;
    let deferred = null, banner = null;

    if (standalone()) document.documentElement.classList.add('is-app');
    if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    // Count visits (once per browser session) so the banner never greets a first-time visitor.
    if (!sessionStorage.getItem('oldworld.visit')) { sessionStorage.setItem('oldworld.visit', '1'); save({ visits: (st().visits || 0) + 1 }); }

    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
    addEventListener('appinstalled', () => { Track.event('app_install'); save({ installed: true }); hideBanner(); toastMsg('Old World is on your home screen.'); });

    const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="ios-share"><path d="M12 3l4 4h-3v8h-2V7H8l4-4zM6 10h3v2H7v8h10v-8h-2v-2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z"/></svg>';
    function steps() {
      if (isIOS) return `<ol class="app-steps"><li>Tap the <b>Share</b> button ${SHARE_ICON} in Safari's toolbar.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Old World appears with your other apps.</li></ol>`;
      if (isAndroid) return `<ol class="app-steps"><li>Tap the <b>⋮</b> menu at the top right of Chrome.</li><li>Tap <b>Add to home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b>. Old World appears with your other apps.</li></ol>`;
      return `<ol class="app-steps"><li>In Chrome or Edge, click the install icon at the right end of the address bar, or open the browser menu and choose <b>Install Old World</b>.</li><li>In Safari on a Mac, choose <b>File → Add to Dock</b>.</li><li>On your phone, open this site and use <b>Add to Home Screen</b>.</li></ol>`;
    }
    function help() {
      const m = el('div', { class: 'share-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'app-title' });
      m.innerHTML = `<div class="share-box app-box"><button class="share-close" type="button" aria-label="Close">&times;</button>
        <img class="app-icon" src="/img/icon-192.png" alt=""><h2 id="app-title">Get the Old World app</h2>
        <p class="app-lede">Add Old World to your home screen. It opens full screen like an app, and recent posts stay readable without a connection.</p>
        ${deferred ? '<button type="button" class="app-go app-install-now">Install Old World</button>' : steps()}</div>`;
      $('.app-install-now', m)?.addEventListener('click', () => { close(); install(); });
      const close = () => m.remove();
      m.addEventListener('click', (e) => { if (e.target === m) close(); });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      $('.share-close', m).addEventListener('click', close);
      document.body.append(m); $('.share-close', m).focus();
    }
    async function install() {
      hideBanner();
      if (deferred) {
        deferred.prompt();
        const choice = await deferred.userChoice.catch(() => ({}));
        deferred = null;
        if (choice.outcome === 'accepted') save({ installed: true });
        return;
      }
      help();
    }
    function hideBanner() { if (banner) { banner.remove(); banner = null; } }
    // Phones only, from the second visit, never while the sign-up box is open; "not now" is remembered for 30 days.
    function maybeBanner() {
      const s = st();
      if (!isPhone || standalone() || s.installed || (s.visits || 0) < 2) return;
      if (s.dismissedAt && Date.now() - s.dismissedAt < 30 * 864e5) return;
      setTimeout(() => {
        if ($('#follow') && !$('#follow').hidden) return;
        banner = el('div', { class: 'app-banner', role: 'region', 'aria-label': 'Get the app' });
        banner.innerHTML = `<img src="/img/icon-192.png" alt=""><span><b>Get the Old World app</b><small>Add it to your home screen</small></span>
          <button type="button" class="app-go">${deferred ? 'Install' : 'How'}</button><button type="button" class="app-x" aria-label="Not now">&times;</button>`;
        $('.app-go', banner).addEventListener('click', install);
        $('.app-x', banner).addEventListener('click', () => { save({ dismissedAt: Date.now() }); hideBanner(); });
        document.body.append(banner);
      }, 6000);
    }
    // A follower signed in on a phone (for example, one who signed up on a computer) is offered the app once.
    // "No" is never asked again; × asks again after 30 days. Returns true if the prompt was shown.
    function maybeMemberPrompt() {
      const s = st();
      const m = ME.member;
      if (!m || !isPhone || standalone() || s.installed || s.offered) return false;
      if (m.app_prompt === 'never') return false;
      if (m.app_prompt_at && Date.now() - Date.parse(m.app_prompt_at) < 30 * 864e5) return false;
      setTimeout(() => {
        if ($('#follow') && !$('#follow').hidden) return;
        if ($('.share-modal')) return;
        const box = el('div', { class: 'share-modal app-ask', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'app-ask-title' });
        box.innerHTML = `<div class="share-box app-box"><button class="share-close" type="button" aria-label="Close, and remind me later">&times;</button>
          <img class="app-icon" src="/img/icon-192.png" alt=""><h2 id="app-ask-title">Get the Old World app</h2>
          <p class="app-lede">If you want the quickest route to updates, save the page as an app.</p>
          <div class="app-ask-btns"><button type="button" class="app-go app-yes">Get the app</button><button type="button" class="app-no">No thanks</button></div>
          <p class="app-ask-note">If you say no, you won't be reminded again.</p></div>`;
        const close = () => box.remove();
        const tell = (action) => post('/api/me/app-prompt', { action }).catch(() => {});
        $('.share-close', box).addEventListener('click', () => { tell('later'); m.app_prompt_at = new Date().toISOString(); close(); });
        $('.app-no', box).addEventListener('click', () => { tell('never'); m.app_prompt = 'never'; close(); });
        $('.app-yes', box).addEventListener('click', () => { save({ offered: true }); close(); install(); });
        document.body.append(box);
        $('.app-yes', box).focus();
      }, 2500);
      return true;
    }
    // After "Save name and get the app" (phones): show how to install. After "go to the site": don't ask again here.
    function fromSignup() {
      const q = new URLSearchParams(location.search);
      if (!q.has('getapp') && !q.has('appoffered')) return false;
      save({ offered: true });
      if (q.has('getapp') && !standalone()) setTimeout(help, 600);
      q.delete('getapp'); q.delete('appoffered');
      history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
      return true;
    }
    return { install, maybeBanner, maybeMemberPrompt, fromSignup, standalone };
  })();

  /* ---------- App notifications: each device chooses what it's notified about ---------- */
  const Notify = (() => {
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    // iPhones and iPads only allow notifications for sites added to the Home Screen.
    const needsInstall = () => isIOS && !App.standalone();
    const available = () => supported() || needsInstall();
    const toKey = (b64) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
    async function currentSub() { if (!supported()) return null; const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }

    let modal = null;
    function close() { if (modal) { modal.remove(); modal = null; } }
    async function open() {
      close();
      modal = el('div', { class: 'share-modal notify-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'notify-title' });
      modal.innerHTML = '<div class="share-box notify-box"><button class="share-close" type="button" aria-label="Close">&times;</button><h2 id="notify-title">Notifications</h2><div class="notify-body"><p class="share-wait">Loading…</p></div></div>';
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
      modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      $('.share-close', modal).addEventListener('click', close);
      document.body.append(modal);
      $('.share-close', modal).focus();
      const body = $('.notify-body', modal);
      if (needsInstall()) {
        body.innerHTML = `<p class="app-lede">On iPhone and iPad, notifications work once Old World is on your Home Screen. Add it, open it from there, then come back here.</p>
          <button type="button" class="app-go notify-install">Show me how</button>`;
        $('.notify-install', body).addEventListener('click', () => { close(); App.install(); });
        return;
      }
      if (!supported()) { body.innerHTML = '<p class="app-lede">This browser doesn’t support notifications. Try the Old World app, or Chrome, Edge, Firefox or Safari.</p>'; return; }
      let info, sub, st = { on: false };
      try {
        info = await getJSON('/api/push/key');
        sub = await currentSub();
        if (sub) st = await post('/api/push/state', { endpoint: sub.endpoint });
      } catch { body.innerHTML = '<p class="app-lede">Notifications can’t be set up right now. Please try again later.</p>'; return; }
      if (!info.key || !info.topics.length) { body.innerHTML = '<p class="app-lede">Notifications aren’t available right now.</p>'; return; }
      const blocked = Notification.permission === 'denied';
      const prefs = st.on ? st.prefs : Object.fromEntries(info.topics.map((t) => [t.k, true]));
      body.innerHTML = `<p class="app-lede">${st.on ? 'Notifications are on for this device. Choose what you’re notified about:' : 'Get a notification on this device when something new is posted. Choose what you’d like:'}</p>
        <div class="notify-opts">${info.topics.map((t) => `<label class="notify-opt"><input type="checkbox" value="${t.k}" ${prefs[t.k] ? 'checked' : ''}><span>${esc(t.label)}${t.k === 'replies' && !ME.member ? '<small>Sign up or sign in to comment, then you can be notified of replies.</small>' : ''}</span></label>`).join('')}</div>
        ${blocked ? '<p class="notify-blocked">Notifications are blocked for this site. Allow them in your phone or browser settings for Old World, then try again.</p>' : ''}
        <div class="notify-actions">${st.on ? '<button type="button" class="notify-off">Turn off notifications</button>' : `<button type="button" class="app-go notify-on" ${blocked ? 'disabled' : ''}>Turn on notifications</button>`}</div>
        <p class="notify-msg" role="status"></p>`;
      const chosen = () => Object.fromEntries($$('.notify-opt input', body).map((i) => [i.value, i.checked]));
      const msg = (t) => { $('.notify-msg', body).textContent = t; };
      if (st.on) {
        $$('.notify-opt input', body).forEach((i) => i.addEventListener('change', async () => {
          try { await post('/api/push/prefs', { endpoint: sub.endpoint, prefs: chosen() }); msg('Saved.'); } catch (err) { msg(err.message); }
        }));
        $('.notify-off', body).addEventListener('click', async () => {
          try { await post('/api/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); } catch { /* already gone */ }
          toastMsg('Notifications turned off for this device.'); close();
        });
        return;
      }
      $('.notify-on', body)?.addEventListener('click', async (e) => {
        e.target.disabled = true; msg('Asking for permission…');
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { msg('Notifications weren’t allowed. You can allow them in your phone or browser settings.'); e.target.disabled = false; return; }
          const reg = await navigator.serviceWorker.ready;
          const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(info.key) });
          await post('/api/push/subscribe', { subscription: s.toJSON(), prefs: chosen() });
          Track.event('notify_on');
          toastMsg('Notifications are on for this device.'); close();
        } catch (err) { msg('This device couldn’t be set up for notifications. Please try again.'); e.target.disabled = false; }
      });
    }
    return { open, available };
  })();

  /* ---------- Request a feature (footer link) ---------- */
  const FeatureRequest = (() => {
    let modal = null;
    const close = () => { if (modal) { modal.remove(); modal = null; } };
    function open() {
      close();
      modal = el('div', { class: 'share-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fr-title' });
      modal.innerHTML = `<form class="share-box fr-box" novalidate>
        <button class="share-close" type="button" aria-label="Close">&times;</button>
        <h2 id="fr-title">Request a feature</h2>
        <p class="app-lede">Is there something you'd like the Old World site to do? Tell me about it.</p>
        <textarea name="body" rows="5" maxlength="2000" placeholder="I'd love to be able to…" aria-label="Your idea" required></textarea>
        ${ME.member ? `<p class="fr-who">Sending as <b>${esc(ME.member.name || 'you')}</b></p>` : '<input name="name" maxlength="60" placeholder="Your name (optional)" aria-label="Your name (optional)">'}
        <input name="website" class="fr-trap" tabindex="-1" autocomplete="off" aria-hidden="true">
        <div class="fr-actions"><button type="submit" class="app-go fr-send">Send request</button></div>
        <p class="fr-msg" role="status"></p></form>`;
      const form = $('form', modal);
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
      modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      $('.share-close', modal).addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('.fr-send', form), msg = $('.fr-msg', form);
        if (form.body.value.trim().length < 5) { msg.textContent = 'Please describe the feature in a few words.'; form.body.focus(); return; }
        btn.disabled = true; msg.textContent = '';
        try {
          await post('/api/feature-requests', { body: form.body.value, name: form.name ? form.name.value : '', website: form.website.value, ft: (BOOT.signup || {}).formToken || '' });
          form.innerHTML = '<h2>Thank you!</h2><p class="app-lede">Your request has been sent. I read every one.</p><div class="fr-actions"><button type="button" class="app-go fr-done">Close</button></div>';
          $('.fr-done', form).addEventListener('click', close);
          Track.event('feature_request');
        } catch (err) { msg.textContent = err.message; btn.disabled = false; }
      });
      document.body.append(modal);
      form.body.focus();
    }
    return { open };
  })();

  /* ---------------- Router ---------------- */
  function route() {
    const h = location.hash;
    let m;
    {
      const pm = h.match(/^#\/(page|post|thread)\/([\w-]+)/) || location.pathname.match(/^\/(post)\/(\d+)/);
      if (pm) Track.view(`/${pm[1]}/${pm[2]}`, pm[1] === 'post' ? Number(pm[2]) : undefined);
      else if (h === '#/gallery') Track.view('/gallery');
      else Track.view(document.body.classList.contains('view-community') ? '/community' : '/');
    }
    if ((m = h.match(/^#\/page\/([\w-]+)/))) return Panel.showPage(m[1]);
    if ((m = h.match(/^#\/post\/(\d+)(?:\/(comments|c\d+))?/))) return Panel.showPost(m[1], m[2] === 'comments' ? true : m[2]);
    if ((m = h.match(/^#\/thread\/(\d+)/))) return Panel.showThread(m[1]);
    if ((m = location.pathname.match(/^\/post\/(\d+)/))) return Panel.showPost(m[1]);
    if (h === '#/gallery') { Panel.close(); return Gallery.open(); }
    Panel.close();
  }
  addEventListener('hashchange', route);
  addEventListener('popstate', route);

  /* ---------------- Init ---------------- */
  BOOT.baseTitle = `${S.site_title} — ${S.tagline}`;
  applySettings();
  countdown();
  new IntersectionObserver(([e]) => $('.timeline-col').classList.toggle('in-view', e.isIntersecting), { rootMargin: '0px 0px -50% 0px' })
    .observe($('#feed'));
  buildNav();
  buildFilters();
  Feed.reset();
  Timeline.load();
  route();
  // Find out who is visiting first, so comments show the right controls (sign-up prompts, or moderation for the author).
  getJSON('/api/me').then((me) => {
    Object.assign(ME, me);
    CommunityView.mount();
    if (me.admin) Composer.mount();
    Follow.autoPrompt(me.admin || !!me.member);
    if (!App.fromSignup() && !App.maybeMemberPrompt()) App.maybeBanner();
    if (me.member && !me.member.name) toastMsg('Welcome! Choose a name the first time you comment.');
  }).catch(() => { CommunityView.mount(); Follow.autoPrompt(false); });
  $('.notify-item').hidden = !Notify.available();
  const foot = $('.site-footer');
  const links = el('p', { class: 'footer-links' });
  if (Follow.enabled) {
    const f = el('a', { href: '#follow' }, 'Follow along');
    f.addEventListener('click', (e) => { e.preventDefault(); Follow.open(); });
    links.append(f, document.createTextNode(' · '));
  }
  if (!App.standalone()) {
    const g = el('a', { href: '#app', class: 'app-link' }, 'Get the app');
    g.addEventListener('click', (e) => { e.preventDefault(); App.install(); });
    links.append(g, document.createTextNode(' · '));
  }
  if (Notify.available()) {
    const nf = el('a', { href: '#notifications' }, 'Notifications');
    nf.addEventListener('click', (e) => { e.preventDefault(); Notify.open(); });
    links.append(nf, document.createTextNode(' · '));
  }
  {
    const fr = el('a', { href: '#request-a-feature' }, 'Request a feature');
    fr.addEventListener('click', (e) => { e.preventDefault(); FeatureRequest.open(); });
    links.append(fr, document.createTextNode(' · '));
  }
  links.append(el('a', { href: '#/page/privacy' }, 'Privacy'));
  // The installed app has no address bar, so it gets a way into the back end. Signed in, it reads "Back end".
  const studio = el('a', { href: '/admin/', class: 'studio-link' }, 'Studio sign-in');
  links.append(studio);
  const studioItem = $('.studio-item');
  const showStudio = (admin) => {
    const show = admin || App.standalone();
    studio.hidden = !show; studioItem.hidden = !show;
    if (admin) { studio.textContent = 'Back end'; $('a', studioItem).textContent = 'Back end'; }
  };
  showStudio(false);
  getJSON('/api/me').then((me) => showStudio(!!me.admin)).catch(() => {});
  foot.append(links);
  if (location.hash === '#follow') Follow.open();
})();
