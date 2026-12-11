(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const view = $('#view');
  const DISPATCH_MAX = 300;
  const MAX_IMAGES = 12;
  const TYPE_NAMES = { video: 'Video', dispatch: 'Note', article: 'Article' };
  let dirty = false;
  let currentEditor = null;

  // Site name or small logo at the top of the sidebar and sign-in screen.
  function applyBrand(b) {
    for (const [id, h] of [['#side-brand', 30], ['#login-brand', 44], ['#m-brand', 26]]) {
      const n = $(id);
      if (!n) continue;
      n.textContent = '';
      if (b.small_logo) { const im = document.createElement('img'); im.src = b.small_logo; im.alt = b.title; im.className = 'brand-logo'; im.style.height = `${h}px`; n.append(im); }
      else n.textContent = b.title;
    }
  }
  fetch('/api/brand').then((r) => r.json()).then(applyBrand).catch(() => {});

  // Phones: the sidebar becomes a menu that slides out from the left.
  const side = $('#side'), sideBackdrop = $('#side-backdrop'), mMenu = $('#m-menu');
  let sideTimer = null;
  function openSide() {
    clearTimeout(sideTimer);
    sideBackdrop.hidden = false;
    requestAnimationFrame(() => document.body.classList.add('side-open'));
    mMenu.setAttribute('aria-expanded', 'true');
    const on = $('.side-nav a.on', side) || $('.side-nav a', side);
    setTimeout(() => on && on.focus({ preventScroll: true }), 250);
  }
  function closeSide() {
    if (!document.body.classList.contains('side-open')) return;
    document.body.classList.remove('side-open');
    mMenu.setAttribute('aria-expanded', 'false');
    sideTimer = setTimeout(() => { sideBackdrop.hidden = true; }, 280);
  }
  mMenu.addEventListener('click', () => (document.body.classList.contains('side-open') ? closeSide() : openSide()));
  sideBackdrop.addEventListener('click', closeSide);
  side.addEventListener('click', (e) => { if (e.target.closest('.side-nav a, .side-foot a')) closeSide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSide(); });
  { // swipe left to close
    let x0 = null;
    side.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    side.addEventListener('touchend', (e) => { if (x0 !== null && x0 - e.changedTouches[0].clientX > 60) closeSide(); x0 = null; });
  }
  // Name of the current section in the phone top bar, and labels on table cells so tables can stack as cards.
  function afterRoute() {
    const on = $('.side-nav a.on');
    $('#m-page').textContent = on ? on.textContent.replace(/\s*\d+$/, '').trim() : '';
  }
  new MutationObserver(() => {
    for (const t of $$('table.list:not([data-labelled])', view)) {
      const heads = $$('thead th', t).map((th) => th.textContent.trim());
      $$('tbody tr', t).forEach((tr) => [...tr.children].forEach((td, i) => { if (heads[i] && !td.dataset.label) td.dataset.label = heads[i]; }));
      t.dataset.labelled = '1';
    }
  }).observe(view, { childList: true, subtree: true });

  // Inside the installed phone app there are no tabs: open site links in place instead of leaving the app.
  const inApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (inApp) {
    document.documentElement.classList.add('is-app');
    const vs = document.querySelector('.side-foot a[href="/"]');
    if (vs) { vs.removeAttribute('target'); vs.textContent = '← Back to the site'; }
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[target="_blank"]');
      if (!a || new URL(a.href, location.href).origin !== location.origin) return;
      e.preventDefault();
      if (dirty && !confirm('You have unsaved changes. Leave this page?')) return;
      location.href = a.href;
    });
  }

  async function api(path, opts = {}) {
    const init = { method: opts.method || 'GET', headers: {} };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
    const r = await fetch(path, init);
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && !path.endsWith('/login')) { showLogin(); throw new Error('Please sign in again.'); }
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }
  async function uploadFiles(files) {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f));
    const data = await api('/admin/api/upload', { method: 'POST', body: fd });
    if (!data.files.length) throw new Error('Only JPG, PNG, GIF, WebP or AVIF images can be uploaded.');
    return data.files;
  }

  let toastTimer;
  function toast(msg, isErr) {
    const t = $('#toast');
    t.textContent = msg; t.className = `toast${isErr ? ' err' : ''}`; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, isErr ? 5000 : 2600);
  }

  const toLocalInput = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : new Date().toISOString());
  const small = (src) => (/^\/uploads\/[\w-]+\.webp$/.test(String(src || '')) && !/-(640|1600)\.webp$/.test(src) ? src.replace(/\.webp$/, '-640.webp') : src);
  const fmt = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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
    } catch { /* invalid */ }
    return '';
  }

  /* ---------------- Auth ---------------- */
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#lu').focus(); }
  function showApp() {
    $('#login').hidden = true; $('#app').hidden = false; route();
    // Badge: comments that need attention (reported or awaiting approval)
    api('/admin/api/comments?filter=none').then(({ counts }) => { const n = counts.reported + counts.pending; $('#nav-comm').textContent = n || ''; }).catch(() => {});
    refreshRequestCount();
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').textContent = '';
    try {
      const codeWrap = $('#lcode-wrap');
      const r = await api('/admin/login', { method: 'POST', body: { username: $('#lu').value, password: $('#lp').value, code: codeWrap.hidden ? undefined : $('#lcode').value } });
      if (r.needCode) { codeWrap.hidden = false; $('#lcode').value = ''; $('#lcode').focus(); return; }
      $('#lp').value = ''; $('#lcode').value = ''; codeWrap.hidden = true;
      showApp();
      if (r.recoveryLeft !== undefined) toast(`Recovery code used. ${r.recoveryLeft} left — make new ones in Settings → Account if you're running low.`);
    } catch (err) { $('#login-error').textContent = err.message; }
  });
  $('#logout').addEventListener('click', async () => { await api('/admin/logout', { method: 'POST' }); showLogin(); });

  /* ---------------- Router ---------------- */
  let lastHash = location.hash;
  function route() {
    if (currentEditor) { currentEditor.destroy(); currentEditor = null; }
    dirty = false;
    const h = location.hash.replace(/^#\/?/, '') || 'posts';
    $$('.side-nav a').forEach((a) => a.classList.toggle('on', h === a.dataset.nav || (a.dataset.nav === 'posts' && h.startsWith('edit/')) || (a.dataset.nav === 'pages' && h.startsWith('pages/'))));
    afterRoute();
    let m;
    if (h === 'posts') return postsView();
    if ((m = h.match(/^new\/(video|dispatch|article)$/))) return composer(m[1]);
    if ((m = h.match(/^edit\/(\d+)$/))) return editPost(Number(m[1]));
    if (h === 'pages') return pagesView();
    if (h === 'gallery') return galleryView();
    if (h === 'followers') return followersView();
    if (h === 'email') return emailView();
    if (h === 'community') return communityView();
    if (h === 'storage') return storageView();
    if (h === 'colors') return colorsView();
    if (h === 'security') return securityView();
    if (h === 'notifications') return notificationsView();
    if (h === 'requests') return requestsView();
    if (h === 'analytics') return analyticsView();
    if (h === 'email-template') return emailTemplateView();
    if ((m = h.match(/^pages\/([\w-]+)$/))) return pageEditor(m[1]);
    if (h === 'settings') return settingsView();
    view.innerHTML = '<div class="empty">Not found.</div>';
  }
  addEventListener('hashchange', () => {
    if (dirty && !confirm('You have unsaved changes. Leave this page?')) {
      history.replaceState(null, '', lastHash);
      return;
    }
    lastHash = location.hash;
    route();
  });
  addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  const markDirty = () => { dirty = true; };
  const go = (hash) => { dirty = false; location.hash = hash; };

  /* ---------------- Posts list ---------------- */
  async function postsView() {
    view.innerHTML = '<h1>Feed posts</h1><p class="sub">Everything in the public feed, newest first.</p><div id="pv">Loading…</div>';
    const [posts, settings] = await Promise.all([api('/admin/api/posts'), api('/admin/api/settings')]);
    const pv = $('#pv');
    pv.innerHTML = `
      ${settings.demoPosts ? `<div class="banner"><span>The feed contains <strong>${settings.demoPosts}</strong> demo posts created for the preview.</span><button class="btn small danger" id="del-demo">Delete all demo posts</button></div>` : ''}
      <div class="toolbar-row">
        <select id="type-filter"><option value="">All types</option><option value="video">Videos</option><option value="dispatch">Notes</option><option value="article">Articles</option></select>
        <span style="flex:1"></span>
        <a class="btn" href="#/new/video">+ Video</a><a class="btn" href="#/new/dispatch">+ Note</a><a class="btn primary" href="#/new/article">+ Article</a>
      </div>
      <div id="table"></div>`;
    const render = () => {
      const t = $('#type-filter').value;
      const list = posts.filter((p) => !t || p.type === t);
      if (!list.length) { $('#table').innerHTML = '<div class="empty">No posts yet.</div>'; return; }
      $('#table').innerHTML = `<table class="list posts-list"><thead><tr><th></th><th>Type</th><th>Post</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>
        ${list.map((p) => {
          const thumb = p.type === 'video' ? `https://i.ytimg.com/vi/${p.video_id}/default.jpg` : p.type === 'dispatch' ? p.images?.[0]?.src : p.cover_image;
          const text = p.title || p.body || '(no text)';
          return `<tr>
            <td class="c-thumb">${thumb ? `<img class="thumb" src="${esc(small(thumb))}" alt="">` : '<span class="thumb"></span>'}</td>
            <td class="c-type"><span class="pill ${p.type}">${TYPE_NAMES[p.type]}</span></td>
            <td class="t"><a href="#/edit/${p.id}" style="color:inherit;text-decoration:none">${esc(text)}</a>${p.is_demo ? ' <span class="pill demo">demo</span>' : ''}</td>
            <td class="nowrap c-date">${fmt(p.published_at)}</td>
            <td class="c-status">${p.status === 'draft' ? '<span class="pill draft">Draft</span>' : 'Published'}</td>
            <td class="nowrap c-act"><a class="btn small" href="#/edit/${p.id}">Edit</a> ${p.status === 'published' ? `<a class="btn small" href="/post/${p.id}" target="_blank" rel="noopener">View</a>` : ''} <button class="btn small danger" data-del="${p.id}">Delete</button></td>
          </tr>`;
        }).join('')}</tbody></table>`;
    };
    $('#type-filter').addEventListener('change', render);
    pv.addEventListener('click', async (e) => {
      const id = e.target.dataset.del;
      if (id && confirm('Delete this post permanently?')) {
        await api(`/admin/api/posts/${id}`, { method: 'DELETE' });
        posts.splice(posts.findIndex((p) => String(p.id) === id), 1);
        render(); toast('Post deleted');
      }
      if (e.target.id === 'del-demo' && confirm('Delete every demo post?')) {
        const r = await api('/admin/api/demo-posts', { method: 'DELETE' });
        toast(`${r.deleted} demo posts deleted`); postsView();
      }
    });
    render();
  }

  async function editPost(id) {
    view.innerHTML = 'Loading…';
    try { composer(null, await api(`/admin/api/posts/${id}`)); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  /* ---------------- Composer ---------------- */
  function composer(type, existing) {
    const post = existing || { type, status: 'published', images: [] };
    type = post.type;
    const isNew = !existing;
    const headings = { video: 'Video post', dispatch: 'Note', article: 'Article' };
    const subs = {
      video: 'Paste a YouTube link and give it a title. It will be embedded in the feed.',
      dispatch: `A short post of up to ${DISPATCH_MAX} characters with up to ${MAX_IMAGES} images shown as a swipeable carousel.`,
      article: 'Long-form, magazine-style writing with images, pull quotes and column layouts.',
    };
    view.innerHTML = `<h1>${isNew ? 'New' : 'Edit'} ${headings[type].toLowerCase()}</h1><p class="sub">${subs[type]}</p>
      <form id="post-form" novalidate>
        <div id="type-fields"></div>
        <div class="card">
          <h2>Publishing</h2>
          <div class="row">
            <div class="field"><label for="f-status">Status</label>
              <select id="f-status"><option value="published">Published — visible in the feed</option><option value="draft">Draft — hidden</option></select></div>
            <div class="field"><label for="f-date">Date</label><input id="f-date" type="datetime-local">
              <div class="hint">Set an earlier date to backfill the chronicle; the feed and timeline are ordered by this date.</div></div>
          </div>
          ${!isNew ? `<div class="field" style="margin:4px 0 0"><label for="f-editnote">Note about this edit (optional, shown publicly)</label>
            <input id="f-editnote" maxlength="300" placeholder="e.g. Corrected a date">
            <div class="hint">Changes to a published post are listed in its public edit history, with the date and what changed.</div></div>` : ''}
        </div>
        <div class="sticky-actions actions">
          <button class="btn primary" type="submit" id="save">${isNew ? 'Publish' : 'Save changes'}</button>
          ${type === 'article' ? '<button class="btn" type="button" id="preview">Preview</button>' : ''}
          <a class="btn" href="#/posts">Cancel</a>
          ${!isNew ? '<span style="flex:1"></span><button class="btn danger" type="button" id="delete">Delete</button>' : ''}
          <div class="form-error" id="form-error" role="alert"></div>
        </div>
      </form>`;
    $('#f-status').value = post.status || 'published';
    $('#f-date').value = toLocalInput(post.published_at);
    const syncSaveLabel = () => { $('#save').textContent = $('#f-status').value === 'draft' ? 'Save draft' : isNew ? 'Publish' : 'Save changes'; };
    $('#f-status').addEventListener('change', syncSaveLabel); syncSaveLabel();

    const fields = $('#type-fields');
    let collect;
    if (type === 'video') collect = videoFields(fields, post);
    if (type === 'dispatch') collect = dispatchFields(fields, post);
    if (type === 'article') collect = articleFields(fields, post);
    $('#post-form').addEventListener('input', markDirty);

    $('#post-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('#form-error').textContent = '';
      const payload = { type, status: $('#f-status').value, published_at: fromLocalInput($('#f-date').value), ...collect(), edit_note: $('#f-editnote')?.value || '' };
      if (payload.error) { $('#form-error').textContent = payload.error; return; }
      const btn = $('#save'); btn.disabled = true;
      try {
        if (isNew) await api('/admin/api/posts', { method: 'POST', body: payload });
        else await api(`/admin/api/posts/${post.id}`, { method: 'PUT', body: payload });
        toast(payload.status === 'draft' ? 'Draft saved' : isNew ? 'Published to the feed' : 'Saved');
        go('#/posts');
      } catch (err) { $('#form-error').textContent = err.message; btn.disabled = false; }
    });
    $('#delete')?.addEventListener('click', async () => {
      if (!confirm('Delete this post permanently?')) return;
      await api(`/admin/api/posts/${post.id}`, { method: 'DELETE' });
      toast('Post deleted'); go('#/posts');
    });
    $('#preview')?.addEventListener('click', () => {
      const d = collect();
      const m = document.createElement('div');
      m.className = 'modal';
      m.innerHTML = `<div class="modal-box"><button class="btn small close">Close</button>
        <h1>${esc(d.title)}</h1>${d.subtitle ? `<p class="dek">${esc(d.subtitle)}</p>` : ''}
        ${d.cover_image ? `<img src="${esc(d.cover_image)}" alt="" style="width:100%;margin-bottom:28px">` : ''}
        <div class="rich">${d.body}</div></div>`;
      m.addEventListener('click', (ev) => { if (ev.target === m || ev.target.classList.contains('close')) m.remove(); });
      document.body.append(m);
    });
  }

  function videoFields(root, post) {
    root.innerHTML = `<div class="card">
      <div class="field"><label for="f-url">YouTube link</label><input id="f-url" type="url" placeholder="https://www.youtube.com/watch?v=…" value="${esc(post.video_url || '')}">
        <div class="yt-preview" id="yt-prev">Paste a link to preview</div></div>
      <div class="field"><label for="f-title">Title</label><input id="f-title" maxlength="300" value="${esc(post.title || '')}"></div>
      <div class="field"><label for="f-body">Caption <span style="font-weight:400;color:#888">(optional)</span></label><textarea id="f-body" rows="3" maxlength="2000">${esc(post.body || '')}</textarea></div>
    </div>`;
    const prev = $('#yt-prev');
    const update = () => {
      const id = youtubeId($('#f-url').value);
      prev.innerHTML = id ? `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="Video thumbnail">` : ($('#f-url').value ? 'That does not look like a YouTube link.' : 'Paste a link to preview');
    };
    $('#f-url').addEventListener('input', update); update();
    if (!post.id) $('#f-url').focus();
    return () => {
      const video_url = $('#f-url').value.trim();
      if (!youtubeId(video_url)) return { error: 'Please paste a valid YouTube link.' };
      if (!$('#f-title').value.trim()) return { error: 'Please add a title.' };
      return { video_url, title: $('#f-title').value.trim(), body: $('#f-body').value.trim() };
    };
  }

  function dispatchFields(root, post) {
    let images = (post.images || []).map((i) => ({ ...i }));
    root.innerHTML = `<div class="card">
      <div class="field ximport"><label for="x-url">Import from X <span style="font-weight:400;color:#888">(optional: paste the link to one of your posts)</span></label>
        <div class="actions"><input id="x-url" type="url" placeholder="https://x.com/yourname/status/…" style="flex:1;min-width:240px">
        <button class="btn" type="button" id="x-go">Import</button></div>
        <div class="hint" id="x-msg">Copies the post's text and full-resolution images here, so you can edit them before posting.</div></div>
      <div class="field"><label for="f-body">Text</label>
        <textarea id="f-body" rows="4" placeholder="What's happening in the workshop?">${esc(post.body || '')}</textarea>
        <div class="counter" id="counter"></div></div>
      <div class="field"><span class="label">Images <span style="font-weight:400;color:#888">(up to ${MAX_IMAGES}; drag to reorder — the first image leads the carousel)</span></span>
        <div class="dropzone" id="dz" tabindex="0" role="button"><strong>Drop images here</strong> or click to choose files</div>
        <input type="file" id="file" accept="image/*" multiple hidden>
        <div class="thumbs" id="thumbs"></div></div>
    </div>`;
    const body = $('#f-body');
    const counter = $('#counter');
    const count = () => {
      const n = [...body.value].length;
      counter.textContent = `${n} / ${DISPATCH_MAX}`;
      counter.classList.toggle('over', n > DISPATCH_MAX);
    };
    body.addEventListener('input', count); count();
    body.focus();

    const thumbs = $('#thumbs');
    let dragIdx = null;
    function render() {
      thumbs.innerHTML = '';
      images.forEach((img, i) => {
        const d = document.createElement('div');
        d.className = `thumb-item${img.uploading ? ' uploading' : ''}`;
        d.draggable = !img.uploading;
        d.innerHTML = `<img src="${esc(img.src)}" alt=""><span class="n">${i + 1}</span><button type="button" class="x" aria-label="Remove image">&times;</button>
          <input placeholder="Alt text" value="${esc(img.alt || '')}" aria-label="Alt text for image ${i + 1}">`;
        $('.x', d).addEventListener('click', () => { images.splice(i, 1); markDirty(); render(); });
        $('input', d).addEventListener('input', (e) => { img.alt = e.target.value; markDirty(); });
        d.addEventListener('dragstart', (e) => { dragIdx = i; d.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
        d.addEventListener('dragend', () => { d.classList.remove('dragging'); dragIdx = null; $$('.thumb-item', thumbs).forEach((x) => x.classList.remove('over')); });
        d.addEventListener('dragover', (e) => { if (dragIdx === null) return; e.preventDefault(); d.classList.add('over'); });
        d.addEventListener('dragleave', () => d.classList.remove('over'));
        d.addEventListener('drop', (e) => {
          if (dragIdx === null) return;
          e.preventDefault(); e.stopPropagation();
          const [moved] = images.splice(dragIdx, 1);
          images.splice(i, 0, moved);
          markDirty(); render();
        });
        thumbs.append(d);
      });
      $('#dz').hidden = images.length >= MAX_IMAGES;
    }
    async function add(files) {
      const room = MAX_IMAGES - images.length;
      const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, room);
      if (files.length > room) toast(`Only ${MAX_IMAGES} images are allowed per note.`, true);
      if (!list.length) return;
      const temps = list.map((f) => ({ src: URL.createObjectURL(f), alt: '', uploading: true }));
      images.push(...temps); render();
      try {
        const up = await uploadFiles(list);
        temps.forEach((t, i) => { URL.revokeObjectURL(t.src); t.src = up[i].src; delete t.uploading; });
        markDirty();
      } catch (err) {
        images = images.filter((x) => !temps.includes(x));
        toast(err.message, true);
      }
      render();
    }
    const dz = $('#dz');
    dz.addEventListener('click', () => $('#file').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
    $('#file').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('drag'); add(e.dataTransfer.files); });
    body.addEventListener('paste', (e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } });
    render();

    // Import from X: fill the text and add the images, all still editable.
    const xGo = $('#x-go');
    const doImport = async () => {
      const url = $('#x-url').value.trim();
      if (!url) { $('#x-url').focus(); return; }
      const msg = $('#x-msg');
      xGo.disabled = true; xGo.textContent = 'Importing…'; msg.textContent = 'Fetching the post and its images…';
      try {
        const r = await api('/admin/api/import-x', { method: 'POST', body: { url } });
        if (r.text && (!body.value.trim() || confirm('Replace the current text with the text from X?'))) body.value = r.text;
        const room = MAX_IMAGES - images.length;
        images.push(...r.images.slice(0, room));
        render(); count(); markDirty();
        const extra = r.images.length > room ? [`${r.images.length - room} image(s) didn't fit (12 maximum).`] : [];
        msg.textContent = [`Imported ${r.images.length} image${r.images.length === 1 ? '' : 's'}${r.text ? ' and the text' : ''}. Edit anything before posting.`, ...r.notes, ...extra].join(' ');
        if ([...body.value].length > DISPATCH_MAX) msg.textContent += ` The text is over ${DISPATCH_MAX} characters: trim it, or post it as an Article instead.`;
        $('#x-url').value = '';
      } catch (err) { msg.textContent = err.message; }
      xGo.disabled = false; xGo.textContent = 'Import';
    };
    xGo.addEventListener('click', doImport);
    $('#x-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doImport(); } });

    return () => {
      if (images.some((i) => i.uploading)) return { error: 'Please wait for images to finish uploading.' };
      const text = body.value.trim();
      if ([...text].length > DISPATCH_MAX) return { error: `Text is limited to ${DISPATCH_MAX} characters.` };
      if (!text && !images.length) return { error: 'Add some text or at least one image.' };
      return { body: text, images: images.map(({ src, alt }) => ({ src, alt })) };
    };
  }

  function coverPicker(root, initial, label = 'Cover image') {
    let src = initial || '';
    root.innerHTML = `<div class="field"><span class="label">${label}</span><div class="cover">
      <img alt="" hidden><div class="actions"><button type="button" class="btn small" data-act="up">Upload image</button>
      <button type="button" class="btn small danger" data-act="rm">Remove</button></div><input type="file" accept="image/*" hidden></div></div>`;
    const img = $('img', root); const file = $('input[type=file]', root);
    const render = () => { img.hidden = !src; img.src = src; $('[data-act=rm]', root).hidden = !src; };
    $('[data-act=up]', root).addEventListener('click', () => file.click());
    $('[data-act=rm]', root).addEventListener('click', () => { src = ''; markDirty(); render(); });
    file.addEventListener('change', async () => {
      try { const [u] = await uploadFiles(file.files); src = u.src; markDirty(); render(); } catch (e) { toast(e.message, true); }
      file.value = '';
    });
    render();
    return () => src;
  }

  function articleFields(root, post) {
    root.innerHTML = `<div class="card">
      <div class="field"><label for="f-title">Headline</label><input id="f-title" maxlength="300" value="${esc(post.title || '')}" style="font:600 22px var(--serif)"></div>
      <div class="field"><label for="f-sub">Standfirst <span style="font-weight:400;color:#888">(the line under the headline)</span></label><input id="f-sub" maxlength="500" value="${esc(post.subtitle || '')}"></div>
      <div id="cover"></div>
    </div>
    <div class="field"><div id="editor"></div></div>
    <div class="card"><div class="field" style="margin:0"><label for="f-excerpt">Feed excerpt <span style="font-weight:400;color:#888">(optional — generated from the text if left empty)</span></label>
      <textarea id="f-excerpt" rows="2" maxlength="600">${esc(post.excerpt || '')}</textarea></div></div>`;
    const getCover = coverPicker($('#cover'), post.cover_image);
    currentEditor = window.OldWorldEditor.create($('#editor'), { html: post.body || '', upload: uploadFiles, onChange: markDirty });
    if (!post.id) $('#f-title').focus();
    return () => {
      const title = $('#f-title').value.trim();
      if (!title) return { error: 'Please add a headline.' };
      return { title, subtitle: $('#f-sub').value.trim(), cover_image: getCover(), body: currentEditor.getHTML(), excerpt: $('#f-excerpt').value.trim() };
    };
  }

  /* ---------------- Pages ---------------- */
  async function pagesView() {
    view.innerHTML = '<h1>Menu pages</h1><p class="sub">The text and image columns that open from the menu across the top of the site.</p><div id="pl">Loading…</div>';
    const pages = await api('/admin/api/pages');
    const order = pages.map((p) => p.slug);
    $('#pl').innerHTML = `<table class="list"><thead><tr><th>Page</th><th>Menu location</th><th>Last edited</th><th></th></tr></thead><tbody>
      ${pages.map((p) => `<tr><td class="t">${esc(p.title)}</td><td>${esc(p.location)}</td>
      <td class="nowrap">${fmt(p.updated_at)}</td><td class="nowrap"><a class="btn small" href="#/pages/${p.slug}">Edit</a> <a class="btn small" href="/#/page/${p.slug}" target="_blank" rel="noopener">View</a></td></tr>`).join('')}
      </tbody></table>`;
  }

  async function pageEditor(slug) {
    view.innerHTML = 'Loading…';
    const page = await api(`/admin/api/pages/${slug}`);
    view.innerHTML = `<h1>Edit page</h1><p class="sub">${slug === 'support' ? 'The shop, its product carousel and your optional support link are added automatically beneath this text.' : 'Opens as a column over the feed when chosen from the menu.'}</p>
      <form id="page-form">
        <div class="card"><div class="field" style="margin:0"><label for="p-title">Title (also used as the menu label)</label><input id="p-title" maxlength="200" value="${esc(page.title)}"></div></div>
        <div id="editor"></div>
        <div class="sticky-actions actions"><button class="btn primary" type="submit">Save page</button><a class="btn" href="#/pages">Cancel</a>
          <a class="btn" href="/#/page/${slug}" target="_blank" rel="noopener">View on site</a><div class="form-error" id="form-error"></div></div>
      </form>`;
    currentEditor = window.OldWorldEditor.create($('#editor'), { html: page.html, upload: uploadFiles, onChange: markDirty });
    $('#p-title').addEventListener('input', markDirty);
    $('#page-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`/admin/api/pages/${slug}`, { method: 'PUT', body: { title: $('#p-title').value, html: currentEditor.getHTML() } });
        dirty = false; toast('Page saved');
      } catch (err) { $('#form-error').textContent = err.message; }
    });
  }

  /* ---------------- Page gallery library ---------------- */
  async function galleryView() {
    view.innerHTML = `<h1>Page gallery</h1><p class="sub">The large page art shown when visitors open "Page Art". Drag to reorder; the first image shows first.</p>
      <div class="dropzone" id="gdz" tabindex="0" role="button"><strong>Drop page art here</strong> or click to choose files — high-resolution scans work best</div>
      <input type="file" id="gfile" accept="image/*" multiple hidden>
      <div class="gal-admin" id="glist"></div>`;
    let items = await api('/admin/api/gallery');
    const list = $('#glist');
    let dragIdx = null;
    function render() {
      list.innerHTML = items.length ? '' : '<div class="empty" style="grid-column:1/-1">No page art yet.</div>';
      items.forEach((it, i) => {
        const c = document.createElement('div');
        c.className = 'gal-card'; c.draggable = true;
        c.innerHTML = `<img src="${esc(small(it.src))}" alt=""><span class="n">${i + 1}</span><button class="x" type="button" aria-label="Take out of gallery">&times;</button>
          <input placeholder="Caption (optional)" value="${esc(it.caption)}" aria-label="Caption for page ${i + 1}">`;
        $('.x', c).addEventListener('click', async () => {
          if (!confirm('Take this image out of the gallery?')) return;
          await api(`/admin/api/gallery/${it.id}`, { method: 'DELETE' });
          items.splice(i, 1); render(); toast('Taken out of the gallery');
        });
        $('input', c).addEventListener('change', async (e) => {
          it.caption = e.target.value;
          await api(`/admin/api/gallery/${it.id}`, { method: 'PUT', body: { caption: it.caption } }); toast('Caption saved');
        });
        c.addEventListener('dragstart', () => { dragIdx = i; c.classList.add('dragging'); });
        c.addEventListener('dragend', () => { c.classList.remove('dragging'); dragIdx = null; $$('.gal-card', list).forEach((x) => x.classList.remove('over')); });
        c.addEventListener('dragover', (e) => { if (dragIdx !== null) { e.preventDefault(); c.classList.add('over'); } });
        c.addEventListener('dragleave', () => c.classList.remove('over'));
        c.addEventListener('drop', async (e) => {
          if (dragIdx === null) return;
          e.preventDefault();
          const [moved] = items.splice(dragIdx, 1); items.splice(i, 0, moved);
          render();
          items = await api('/admin/api/gallery/order', { method: 'PUT', body: { ids: items.map((x) => x.id) } });
          toast('Order saved');
        });
        list.append(c);
      });
    }
    async function add(files) {
      const imgs = [...files].filter((f) => f.type.startsWith('image/'));
      if (!imgs.length) return;
      toast(`Uploading ${imgs.length} image${imgs.length > 1 ? 's' : ''}…`);
      try {
        for (let i = 0; i < imgs.length; i += 12) {
          const up = await uploadFiles(imgs.slice(i, i + 12));
          items = await api('/admin/api/gallery', { method: 'POST', body: { items: up.map((u) => ({ src: u.src })) } });
        }
        render(); toast('Added to the gallery');
      } catch (e) { toast(e.message, true); }
    }
    const dz = $('#gdz');
    dz.addEventListener('click', () => $('#gfile').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#gfile').click(); } });
    $('#gfile').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('drag'); add(e.dataTransfer.files); });
    render();
  }

  /* ---------------- Community moderation ---------------- */
  async function communityView(filter = 'all') {
    view.innerHTML = 'Loading…';
    const [{ comments, counts }, { settings: s }] = await Promise.all([api(`/admin/api/comments?filter=${filter}`), api('/admin/api/settings')]);
    const tabs = [['all', 'All'], ['reported', 'Reported'], ['pending', 'Awaiting approval'], ['hidden', 'Hidden'], ['pinned', 'Pinned']];
    view.innerHTML = `<h1>Community</h1><p class="sub">Every comment and question from readers, newest first. You can also do all of this directly on the site while signed in.</p>
      <div class="card"><h2>Settings</h2>
        <label class="check"><input type="checkbox" id="c-on" ${s.comments_enabled ? 'checked' : ''}> Comments are open</label>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="c-approve" ${s.comments_require_approval ? 'checked' : ''}> Hold new comments until I approve them</label>
        <div class="field" style="margin:12px 0 0"><label for="c-prompt">Prompt in the Community feed</label><input id="c-prompt" value="${esc(s.community_prompt)}" style="max-width:420px"></div>
        <div class="actions" style="margin-top:12px"><button class="btn" id="c-save" type="button">Save settings</button></div>
      </div>
      <div class="tabs">${tabs.map(([k, l]) => `<button type="button" class="tab${k === filter ? ' on' : ''}" data-f="${k}">${l} <span>${counts[k]}</span></button>`).join('')}</div>
      <div id="c-list"></div>`;
    const list = $('#c-list');
    if (!comments.length) list.innerHTML = '<div class="empty">Nothing here.</div>';
    for (const c of comments) {
      const row = document.createElement('div');
      row.className = `mod${c.status !== 'visible' ? ` ${c.status}` : ''}`;
      const where = c.post_id ? `on <a href="/#/post/${c.post_id}/c${c.id}" target="_blank" rel="noopener">${esc(c.post_title || 'a post')}</a>` : c.parent_id ? `reply in <a href="/#/thread/${c.id}" target="_blank" rel="noopener">a community thread</a>` : `<a href="/#/thread/${c.id}" target="_blank" rel="noopener">community post</a>`;
      row.innerHTML = `<div class="mod-head"><b>${esc(c.author)}</b>${c.is_author ? ' <span class="pill article">You</span>' : ''} · ${where} · <span class="muted">${fmt(c.created_at)}</span>
          ${c.pinned ? ' <span class="pill demo">Pinned</span>' : ''}${c.status !== 'visible' ? ` <span class="pill draft">${c.status === 'pending' ? 'Awaiting approval' : 'Hidden'}</span>` : ''}
          ${c.reports ? ` <span class="pill video">Reported ×${c.reports}</span>` : ''} <span class="muted">· ♥ ${c.likes}${c.liked ? ' (incl. you)' : ''}</span></div>
        <p class="mod-body">${esc(c.body)}</p>
        <div class="actions">
          ${c.status === 'pending' ? '<button class="btn small primary" data-a="approve">Approve</button>' : ''}
          <button class="btn small" data-a="like">${c.liked ? 'Unlike' : 'Like'}</button>
          <button class="btn small" data-a="reply">Reply</button>
          <button class="btn small" data-a="pin">${c.pinned ? 'Unpin' : 'Pin'}</button>
          <button class="btn small" data-a="hide">${c.status === 'hidden' ? 'Show' : 'Hide'}</button>
          ${c.reports && c.status !== 'hidden' ? '<button class="btn small" data-a="clear">Dismiss reports</button>' : ''}
          ${!c.is_author && c.member_id ? '<button class="btn small" data-a="ban">Ban author</button>' : ''}
          <button class="btn small danger" data-a="delete">Delete</button>
        </div><div class="mod-reply"></div>`;
      row.addEventListener('click', async (e) => {
        const a = e.target.dataset.a;
        if (!a) return;
        const send = (url, body, method = 'POST') => api(url, { method, body });
        try {
          if (a === 'approve') await send(`/admin/api/comments/${c.id}`, { status: 'visible' }, 'PUT');
          if (a === 'clear') await send(`/admin/api/comments/${c.id}`, { status: 'visible' }, 'PUT');
          if (a === 'pin') await send(`/admin/api/comments/${c.id}`, { pinned: !c.pinned }, 'PUT');
          if (a === 'hide') await send(`/admin/api/comments/${c.id}`, { status: c.status === 'hidden' ? 'visible' : 'hidden' }, 'PUT');
          if (a === 'like') await send(`/api/comments/${c.id}/like`);
          if (a === 'delete') { if (!confirm('Delete this comment and its replies?')) return; await send(`/admin/api/comments/${c.id}`, undefined, 'DELETE'); }
          if (a === 'ban') { if (!confirm(`Ban ${c.author} from commenting? All their comments are hidden.`)) return; await send(`/admin/api/members/${c.member_id}`, { banned: true }, 'PUT'); }
          if (a === 'reply') {
            const box = $('.mod-reply', row);
            box.innerHTML = '<textarea rows="3" placeholder="Your reply (posted as the author)"></textarea><div class="actions" style="margin-top:6px"><button class="btn small primary" type="button">Post reply</button></div>';
            $('textarea', box).focus();
            $('button', box).addEventListener('click', async () => {
              const body = $('textarea', box).value.trim();
              if (!body) return;
              const url = c.post_id ? `/api/posts/${c.post_id}/comments` : '/api/community';
              try { await send(url, { body, parent_id: c.id }); toast('Reply posted'); communityView(filter); } catch (err) { toast(err.message, true); }
            });
            return;
          }
          communityView(filter);
        } catch (err) { toast(err.message, true); }
      });
      list.append(row);
    }
    view.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => communityView(t.dataset.f)));
    $('#c-save').addEventListener('click', async () => {
      await api('/admin/api/settings', { method: 'PUT', body: { comments_enabled: $('#c-on').checked, comments_require_approval: $('#c-approve').checked, community_prompt: $('#c-prompt').value } });
      toast('Settings saved');
    });
  }

  /* ---------------- Followers ---------------- */
  async function followersView() {
    view.innerHTML = '<h1>Followers</h1><p class="sub">Everyone who signed up to follow along. Addresses are stored encrypted and only shown here.</p><div id="fv">Loading…</div>';
    let list = await api('/admin/api/subscribers');
    const fv = $('#fv');
    const count = (f) => list.filter(f).length;
    const yes = '<span class="yes">✓</span>';
    fv.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${count((s) => s.status === 'confirmed')}</b><span>Confirmed followers</span></div>
        <div class="stat"><b>${count((s) => s.status === 'confirmed' && s.daily)}</b><span>Any day a new post is made</span></div>
        <div class="stat"><b>${count((s) => s.status === 'confirmed' && s.weekly)}</b><span>Weekly update</span></div>
        <div class="stat"><b>${count((s) => s.status === 'confirmed' && s.book)}</b><span>Only when the book is ready</span></div>
        <div class="stat muted"><b>${count((s) => s.status === 'pending')}</b><span>Waiting to confirm</span></div>
        <div class="stat muted"><b>${count((s) => s.status === 'unsubscribed')}</b><span>Unsubscribed</span></div>
      </div>
      <div class="toolbar-row">
        <input id="f-search" placeholder="Search by email" style="max-width:280px">
        <select id="f-status"><option value="confirmed">Confirmed</option><option value="pending">Waiting to confirm</option><option value="unsubscribed">Unsubscribed</option><option value="">All</option></select>
        <span style="flex:1"></span>
        <a class="btn" id="f-export" href="/admin/api/subscribers.csv?status=confirmed">Download spreadsheet (CSV)</a>
      </div>
      <div id="f-table"></div>
      <p class="hint" style="margin-top:12px">People who don't confirm within 7 days are removed automatically. "Delete" erases an address completely (use this if someone asks to be forgotten).</p>`;
    const render = () => {
      const q = $('#f-search').value.trim().toLowerCase();
      const st = $('#f-status').value;
      $('#f-export').href = `/admin/api/subscribers.csv?status=${st || 'all'}`;
      const rows = list.filter((s) => (!st || s.status === st) && (!q || s.email.includes(q)));
      if (!rows.length) { $('#f-table').innerHTML = '<div class="empty">No followers here yet.</div>'; return; }
      $('#f-table').innerHTML = `<table class="list"><thead><tr><th>Email</th><th>Name</th><th>Any new post</th><th>Weekly</th><th>Book ready</th><th>Status</th><th>Signed up</th><th></th></tr></thead><tbody>
        ${rows.map((s) => `<tr><td class="t">${esc(s.email)}</td><td>${esc(s.name)}${s.banned ? ' <span class="pill draft">Banned</span>' : ''}</td><td>${s.daily ? yes : ''}</td><td>${s.weekly ? yes : ''}</td><td>${s.book ? yes : ''}</td>
        <td>${s.status === 'confirmed' ? 'Confirmed' : s.status === 'pending' ? '<span class="pill draft">Waiting</span>' : '<span class="pill draft">Unsubscribed</span>'}</td>
        <td class="nowrap">${fmt(s.created_at)}</td><td class="nowrap"><button class="btn small" data-ban="${s.id}">${s.banned ? 'Unban' : 'Ban from commenting'}</button> <button class="btn small danger" data-del="${s.id}">Delete</button></td></tr>`).join('')}</tbody></table>`;
    };
    $('#f-search').addEventListener('input', render);
    $('#f-status').addEventListener('change', render);
    fv.addEventListener('click', async (e) => {
      const banId = e.target.dataset.ban;
      if (banId) {
        const m = list.find((x) => String(x.id) === banId);
        if (!m.banned && !confirm(`Ban ${m.name || m.email} from commenting? Their comments are hidden and they are signed out.`)) return;
        await api(`/admin/api/members/${banId}`, { method: 'PUT', body: { banned: !m.banned } });
        m.banned = !m.banned; render(); toast(m.banned ? 'Banned' : 'Unbanned'); return;
      }
      const id = e.target.dataset.del;
      if (!id) return;
      const s = list.find((x) => String(x.id) === id);
      if (!confirm(`Erase ${s.email} completely? This cannot be undone.`)) return;
      await api(`/admin/api/subscribers/${id}`, { method: 'DELETE' });
      list = list.filter((x) => x !== s); render(); toast('Erased');
    });
    render();
  }

  /* ---------------- Email & announcements ---------------- */
  async function emailView() {
    view.innerHTML = 'Loading…';
    const [st, { settings: s }, history] = await Promise.all([api('/admin/api/email/status'), api('/admin/api/settings'), api('/admin/api/announcements')]);
    const ok = (v, yesText, noText) => (v ? `<span class="status-ok">${yesText}</span>` : `<span class="status-off">${noText}</span>`);
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const zones = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Paris', 'Australia/Sydney', 'UTC'];
    if (!zones.includes(s.email_timezone)) zones.unshift(s.email_timezone);
    const hour = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
    view.innerHTML = `<h1>Email &amp; announcements</h1><p class="sub">Automatic updates to followers, and one-off announcements such as the crowdfunding launch.</p>
      <div class="card"><h2>Status</h2>
        <table class="kv">
          <tr><td>Sending service</td><td>${ok(st.smtp, 'Connected', 'Not connected — add the SMTP settings to /etc/oldworld.env')}</td></tr>
          <tr><td>Address encryption</td><td>${ok(st.keyReady, 'On', 'Off — EMAIL_KEY is missing, so sign-ups are disabled')}</td></tr>
          <tr><td>Bot check (Cloudflare Turnstile)</td><td>${ok(st.turnstile, 'On', 'Off (optional; other bot protection is active)')}</td></tr>
          <tr><td>Site address for links</td><td>${ok(st.publicUrl, 'Set', 'PUBLIC_URL is not set — links in emails will be wrong')}</td></tr>
          <tr><td>Queue</td><td>${st.queue.queued || 0} waiting · ${st.queue.sent || 0} sent · ${st.queue.failed || 0} failed</td></tr>
          ${st.lastError ? `<tr><td>Last error</td><td class="status-off">${esc(st.lastError.error)}</td></tr>` : ''}
        </table>
        <div class="actions" style="margin-top:14px"><input id="t-to" type="email" placeholder="Your email address" value="${esc(s.email_test_address)}" style="max-width:280px"><button class="btn" id="t-send" type="button">Send a test email</button></div>
      </div>

      <div class="card"><h2>Write an announcement</h2>
        <p class="hint" style="margin-top:-6px">For news that shouldn't wait for the digest, like the crowdfunding launch or the book going on sale.</p>
        <div class="field"><label for="a-subject">Subject</label><input id="a-subject" maxlength="200" placeholder="e.g. Old World Issue #1 is now crowdfunding"></div>
        <div class="field"><div id="a-editor"></div></div>
        <div class="field"><label for="a-aud">Send to</label><select id="a-aud" style="max-width:420px">
          <option value="all">Everyone who follows (${st.audiences.all})</option>
          <option value="book">"Only when the book is ready" followers (${st.audiences.book})</option>
          <option value="weekly">Weekly-update followers (${st.audiences.weekly})</option>
          <option value="daily">"Any day a new post is made" followers (${st.audiences.daily})</option></select></div>
        <label class="check" style="margin:4px 0 14px"><input type="checkbox" id="a-push"> Also send as an app notification (to devices that chose Announcements)</label>
        <div class="actions"><button class="btn" id="a-test" type="button">Send a test to me</button><button class="btn primary" id="a-send" type="button">Send announcement</button></div>
        ${history.length ? `<h2 style="margin-top:26px">Sent announcements</h2><table class="list"><thead><tr><th>Subject</th><th>To</th><th>Delivered</th><th>Date</th></tr></thead><tbody>
          ${history.map((h) => `<tr><td class="t">${esc(h.subject)}</td><td>${esc(h.audience)}</td><td>${h.sent} of ${h.recipients}${h.failed ? ` (${h.failed} failed)` : ''}</td><td class="nowrap">${fmt(h.created_at)}</td></tr>`).join('')}</tbody></table>` : ''}
      </div>

      <form id="e-form">
        <div class="card"><h2>Automatic updates</h2>
          <p class="hint" style="margin-top:-6px">New posts are gathered into one email: daily for "any day a new post is made", weekly for "weekly update". Nothing is sent when there are no new posts. Demo posts and posts dated more than two weeks back are never sent.</p>
          <div class="row">
            <div class="field"><label for="e-hour">Send at</label><select id="e-hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${Number(s.email_digest_hour) === h ? 'selected' : ''}>${hour(h)}</option>`).join('')}</select></div>
            <div class="field"><label for="e-day">Weekly update on</label><select id="e-day">${days.map((d, i) => `<option value="${i}" ${Number(s.email_weekly_day) === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
            <div class="field"><label for="e-tz">Time zone</label><select id="e-tz">${zones.map((z) => `<option ${z === s.email_timezone ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></div>
          </div>
          <p class="hint">Last daily check: ${esc(st.lastDaily || 'not yet')} · Last weekly: ${esc(st.lastWeekly || 'not yet')}</p>
        </div>
        <div class="card"><h2>Sender details</h2>
          <div class="row">
            <div class="field"><label for="e-reply">Replies go to</label><input id="e-reply" type="email" value="${esc(s.email_reply_to)}" placeholder="Your own inbox"><div class="hint">Followers who reply to an email reach this address.</div></div>
            <div class="field"><label for="e-postal">Mailing address (shown in the email footer)</label><input id="e-postal" value="${esc(s.email_postal_address)}" placeholder="PO Box or business address"><div class="hint">US law (CAN-SPAM) requires a postal address in marketing emails. A PO box is fine.</div></div>
          </div>
        </div>
        <div class="card"><h2>Sign-up prompt</h2>
          <div class="row">
            <div class="field"><label for="e-title">Heading</label><input id="e-title" value="${esc(s.signup_title)}"></div>
            <div class="field"><label for="e-delay">Show to new visitors after (seconds)</label><input id="e-delay" type="number" min="3" max="300" value="${esc(s.signup_prompt_delay)}"></div>
          </div>
          <div class="field"><label for="e-text">Text</label><input id="e-text" value="${esc(s.signup_text)}"></div>
          <label class="check"><input type="checkbox" id="e-on" ${s.signup_prompt_enabled ? 'checked' : ''}> Pop up the prompt for new visitors (the Follow along button is always in the menu)</label>
        </div>
        <div class="sticky-actions actions"><button class="btn primary" type="submit">Save email settings</button><div class="form-error" id="form-error"></div></div>
      </form>`;

    currentEditor = window.OldWorldEditor.create($('#a-editor'), { html: '', upload: uploadFiles, onChange: markDirty, placeholder: 'Write your announcement…' });
    $('#e-form').addEventListener('input', markDirty);
    $('#e-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/admin/api/settings', { method: 'PUT', body: {
          email_digest_hour: Number($('#e-hour').value), email_weekly_day: Number($('#e-day').value), email_timezone: $('#e-tz').value,
          email_reply_to: $('#e-reply').value, email_postal_address: $('#e-postal').value,
          signup_title: $('#e-title').value, signup_text: $('#e-text').value, signup_prompt_delay: Number($('#e-delay').value), signup_prompt_enabled: $('#e-on').checked,
        } });
        dirty = false; toast('Email settings saved');
      } catch (err) { $('#form-error').textContent = err.message; }
    });
    const testTo = () => $('#t-to').value.trim();
    $('#t-send').addEventListener('click', async () => {
      try { await api('/admin/api/email/test', { method: 'POST', body: { to: testTo() } }); toast(`Test sent to ${testTo()}`); } catch (err) { toast(err.message, true); }
    });
    $('#a-test').addEventListener('click', async () => {
      if (!testTo()) { toast('Enter your address under Status first.', true); $('#t-to').focus(); return; }
      try {
        await api('/admin/api/email/test', { method: 'POST', body: { to: testTo(), subject: $('#a-subject').value, html: currentEditor.getHTML() } });
        toast(`Test sent to ${testTo()}`);
      } catch (err) { toast(err.message, true); }
    });
    $('#a-send').addEventListener('click', async () => {
      const aud = $('#a-aud');
      const label = aud.options[aud.selectedIndex].textContent;
      if (!$('#a-subject').value.trim() || !currentEditor.getHTML()) { toast('Add a subject and a message.', true); return; }
      if (!confirm(`Send "${$('#a-subject').value}" to ${label}? This cannot be undone.`)) return;
      try {
        const r = await api('/admin/api/announcements', { method: 'POST', body: { subject: $('#a-subject').value, html: currentEditor.getHTML(), audience: aud.value, push: $('#a-push').checked } });
        dirty = false; toast(`Sending to ${r.recipients} followers`); emailView();
      } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- Analytics ---------------- */
  let anDays = 30;
  async function analyticsView() {
    view.innerHTML = 'Loading…';
    const r = await api(`/admin/api/analytics?days=${anDays}`);
    const n = (x) => Number(x || 0).toLocaleString();
    const change = (cur, prev) => {
      if (!prev && !cur) return '<span class="an-chg flat">no change</span>';
      if (!prev) return '<span class="an-chg up">▲ new</span>';
      const pct = Math.round(((cur - prev) / prev) * 100);
      if (pct === 0) return '<span class="an-chg flat">no change</span>';
      return `<span class="an-chg ${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span>`;
    };
    const T = r.totals, P = r.previous;
    const tile = (label, val, cur, prev, hint = '') => `<div class="stat an-tile"><b>${val}</b><span>${label}</span>${change(cur, prev)}${hint ? `<small>${hint}</small>` : ''}</div>`;
    const rangeLabel = { 7: 'last 7 days', 30: 'last 30 days', 90: 'last 90 days', 365: 'last 12 months' }[r.days];
    const countryName = (() => { let dn = null; try { dn = new Intl.DisplayNames(undefined, { type: 'region' }); } catch {} return (c) => { try { return (dn && dn.of(c)) || c; } catch { return c; } }; })();
    const flag = (c) => (/^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0))) : '');
    const prettyPath = (p) => (p === '/' ? 'Home (Update Feed)' : p === '/community' ? 'Community' : p === '/gallery' ? 'Page Art gallery' : p.startsWith('/page/') ? `Page: ${p.slice(6).replace(/-/g, ' ')}` : p);
    // A ranked list with a bar behind each row (one hue; the number is always written out).
    const list = (title, rows, { key = 'k', val = 'visitors', label = (x) => esc(x[key] || '—'), unit = 'visitors', note = '', empty = 'Nothing yet.' } = {}) => {
      const max = Math.max(1, ...rows.map((x) => x[val] || 0));
      return `<div class="card an-card"><h2>${title}</h2>${rows.length ? `<table class="an-list"><tbody>${rows.map((x) => `
        <tr><td class="an-k"><span class="an-bar" style="width:${Math.max(2, ((x[val] || 0) / max) * 100)}%"></span><span class="an-lbl">${label(x)}</span></td><td class="an-v">${n(x[val])}</td></tr>`).join('')}</tbody></table>
        <div class="an-unit">${unit}</div>` : `<p class="hint">${empty}</p>`}${note}</div>`;
    };

    view.innerHTML = `<div class="an-head"><div><h1>Analytics</h1><p class="sub">Anonymous visitor statistics for the ${rangeLabel}, compared with the ${rangeLabel.replace('last', 'previous')}. Your own visits while signed in aren't counted.</p></div>
      <div class="an-range">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']].map(([d, l]) => `<button type="button" class="btn small${d === r.days ? ' primary' : ''}" data-days="${d}">${l}</button>`).join('')}</div></div>
      <div class="card an-device" id="an-device"></div>
      <p class="an-live"><span class="an-dot" aria-hidden="true"></span>${n(r.live)} ${r.live === 1 ? 'person' : 'people'} on the site in the last 30 minutes</p>
      <div class="stats an-tiles">
        ${tile('Visitors', n(T.visitors), T.visitors, P.visitors, 'counted once per day')}
        ${tile('Page views', n(T.views), T.views, P.views)}
        ${tile('New followers', n(T.follows), T.follows, P.follows, `${n(T.followSubmits)} signed up, ${n(T.follows)} confirmed`)}
        ${tile('From emails', n(T.emailClicks), T.emailClicks, P.emailClicks, 'visits from update emails')}
        ${tile('Shop clicks', n(T.shopClicks), T.shopClicks, P.shopClicks, 'to your shop')}
      </div>
      <div class="card"><div class="an-chart-head"><h2>Visitors and page views per day</h2>
        <div class="an-legend"><span><i style="background:#5a8a3a"></i>Visitors</span><span><i style="background:#2f6fb5"></i>Page views</span>
        <button type="button" class="linklike an-astable" id="an-table-btn">Show as a table</button></div></div>
        <div class="an-chart" id="an-chart"></div><div id="an-table" hidden></div></div>
      <div class="an-grid">
        <div class="card an-card an-wide"><h2>Top posts</h2>${r.posts.length ? `<table class="an-table"><thead><tr><th>Post</th><th>Views</th><th>Visitors</th><th>Read (articles)</th></tr></thead><tbody>${r.posts.map((p) => `
          <tr><td><span class="an-type">${esc(TYPE_NAMES[p.type] || '')}</span> ${esc(p.title)}</td><td>${n(p.views)}</td><td>${n(p.visitors)}</td>
          <td>${p.readAvg == null ? '—' : `${p.readAvg}% on average · ${p.finished}% reached the end`}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">No posts opened yet.</p>'}</div>
        ${list('Where visitors come from', r.sources, { note: '<p class="hint">“Direct” means a typed address, a bookmark, the app, or an app that hides where links come from (many messaging apps do).</p>' })}
        ${list('Pages', r.pages.map((x) => ({ ...x, k: prettyPath(x.k) })), { val: 'views', unit: 'views' })}
        ${list('Countries', r.countries, { label: (x) => `${flag(x.k)} ${esc(countryName(x.k))}`, note: r.countryUnknown && !r.countries.length ? `<p class="hint">Countries aren't being received yet. In the AWS CloudFront console, open your distribution → <b>Behaviors</b> → edit the default behavior → under <b>Origin request policy</b> choose one that includes the <code>CloudFront-Viewer-Country</code> header (for example <b>AllViewerAndCloudFrontHeaders-2022-06</b>), then save.</p>` : '' })}
        ${list('Devices', r.devices)}
        ${list('Browsers', r.browsers)}
        ${list('Operating systems', r.systems)}
        ${list('Installed app or browser', r.app)}
        ${list('Update emails', r.campaigns, { val: 'views', unit: 'visits from each email', label: (x) => esc(x.k.replace(/^(daily|weekly)-/, (m, k) => `${k[0].toUpperCase()}${k.slice(1)} update, `).replace(/^announcement-/, 'Announcement: ').replace(/-/g, ' ')), empty: 'No visits from emails yet.' })}
        ${list('Page Art viewed', r.gallery, { val: 'n', unit: 'times opened full screen' })}
        ${list('Shop clicks', r.shop, { val: 'n', unit: 'clicks', empty: 'No shop clicks yet.' })}
        ${list('Follow sign-ups: where the box was opened', r.followFrom, { val: 'n', unit: 'sign-ups' })}
        ${list('Follow sign-ups: what they chose', r.followPrefs, { val: 'n', unit: 'confirmed followers' })}
        <div class="card an-card"><h2>Engagement</h2><table class="an-list"><tbody>
          <tr><td>Likes</td><td class="an-v">${n(T.likes)}</td></tr><tr><td>Comments</td><td class="an-v">${n(T.comments)}</td></tr>
          <tr><td>Shares opened</td><td class="an-v">${n(T.shares)}</td></tr><tr><td>App installs</td><td class="an-v">${n(T.appInstalls)}</td></tr>
          <tr><td>Visitors using the app</td><td class="an-v">${n(T.appVisits)}</td></tr></tbody></table></div>
      </div>
      <p class="hint an-privacy">How visitors' privacy is protected: no cookies, no IP addresses and nothing that identifies a person is stored. Each visitor gets an anonymous code that changes every day and can't be traced back, so nobody can be followed from day to day. Detailed records are deleted after 13 months.</p>`;

    $$('.an-range [data-days]').forEach((b) => b.addEventListener('click', () => { anDays = Number(b.dataset.days); analyticsView(); }));
    deviceSwitch();
    drawChart($('#an-chart'), r.series);
    $('#an-table').innerHTML = `<table class="an-table"><thead><tr><th>Day</th><th>Visitors</th><th>Page views</th></tr></thead><tbody>${r.series.slice().reverse().map((d) => `<tr><td>${d.day}</td><td>${n(d.visitors)}</td><td>${n(d.views)}</td></tr>`).join('')}</tbody></table>`;
    $('#an-table-btn').addEventListener('click', (e) => {
      const t = $('#an-table'); t.hidden = !t.hidden; $('#an-chart').hidden = !t.hidden;
      e.target.textContent = t.hidden ? 'Show as a table' : 'Show as a chart';
    });
  }

  // "Don't count this device" switch, plus a private link for devices where you aren't signed in.
  async function deviceSwitch() {
    const box = $('#an-device');
    if (!box) return;
    const d = await api('/admin/api/analytics/device');
    const full = `${location.origin}${d.link}`;
    box.innerHTML = `<div class="an-dev-row">
        <label class="an-switch"><input type="checkbox" id="an-nocount" ${d.excluded ? 'checked' : ''}><span class="an-slider" aria-hidden="true"></span>
          <span><b>Don't count this device</b><small id="an-dev-state">${d.excluded ? 'This browser is left out of the statistics, signed in or not.' : 'This browser is only left out while you’re signed in.'}</small></span></label>
      </div>
      <details class="an-dev-more"><summary>Private link for your other devices</summary>
        <p class="hint">Open this link once on any phone, tablet or browser to leave it out, without signing in. The installed app, Safari and other browsers each need it separately. Keep it to yourself.</p>
        <div class="an-link"><input readonly value="${esc(full)}" aria-label="Private link"><button type="button" class="btn small" id="an-copy">Copy</button><button type="button" class="btn small" id="an-renew">Make a new link</button></div>
      </details>`;
    $('#an-nocount').addEventListener('change', async (e) => {
      try {
        const r = await api('/admin/api/analytics/device', { method: 'POST', body: { exclude: e.target.checked } });
        $('#an-dev-state').textContent = r.excluded ? 'This browser is left out of the statistics, signed in or not.' : 'This browser is only left out while you’re signed in.';
        toast(r.excluded ? 'This device won’t be counted' : 'This device is counted when you’re signed out');
      } catch (err) { e.target.checked = !e.target.checked; toast(err.message, true); }
    });
    $('#an-copy').addEventListener('click', async () => {
      const inp = $('.an-link input', box);
      try { await navigator.clipboard.writeText(inp.value); toast('Link copied'); } catch { inp.select(); document.execCommand('copy'); toast('Link copied'); }
    });
    $('#an-renew').addEventListener('click', async () => {
      if (!confirm('Make a new private link? The old one stops working (devices already marked stay marked).')) return;
      const r = await api('/admin/api/analytics/link', { method: 'POST' });
      $('.an-link input', box).value = `${location.origin}${r.link}`;
      toast('New link made');
    });
  }

  // Line chart: two series on one count axis, thin lines, light grid, crosshair tooltip on hover.
  function drawChart(box, data) {
    const W = Math.max(320, box.clientWidth || 800), H = 240, m = { t: 14, r: 64, b: 28, l: 44 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const max = Math.max(4, ...data.map((d) => Math.max(d.views, d.visitors)));
    const step = Math.pow(10, Math.floor(Math.log10(max))) / (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 0.5 : max / Math.pow(10, Math.floor(Math.log10(max))) > 2 ? 1 : 2);
    const top = Math.ceil(max / step) * step;
    const x = (i) => m.l + (data.length < 2 ? iw / 2 : (i / (data.length - 1)) * iw);
    const y = (v) => m.t + ih - (v / top) * ih;
    const line = (k) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
    const ticks = []; for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
    const fmtDay = (s) => new Date(`${s}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const every = Math.max(1, Math.ceil(data.length / 7));
    const last = data[data.length - 1] || { views: 0, visitors: 0 };
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Visitors and page views per day">
      ${ticks.map((v) => `<line x1="${m.l}" x2="${m.l + iw}" y1="${y(v)}" y2="${y(v)}" stroke="#e7e3d8" stroke-width="1"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" class="an-ax">${Number(v).toLocaleString()}</text>`).join('')}
      ${data.map((d, i) => (i % every === 0 || i === data.length - 1) && (i === data.length - 1 || data.length - 1 - i >= every / 2) ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="an-ax">${fmtDay(d.day)}</text>` : '').join('')}
      <path d="${line('views')}" fill="none" stroke="#2f6fb5" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="${line('visitors')}" fill="none" stroke="#5a8a3a" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <text x="${x(data.length - 1) + 8}" y="${y(last.views) + 4}" class="an-dl">Views</text>
      <text x="${x(data.length - 1) + 8}" y="${y(last.visitors) + (Math.abs(y(last.visitors) - y(last.views)) < 14 ? 16 : 4)}" class="an-dl">Visitors</text>
      <g class="an-hover" visibility="hidden"><line class="an-cross" y1="${m.t}" y2="${m.t + ih}" stroke="#9a9484" stroke-width="1"/>
        <circle class="an-p1" r="4.5" fill="#2f6fb5" stroke="#fff" stroke-width="2"/><circle class="an-p2" r="4.5" fill="#5a8a3a" stroke="#fff" stroke-width="2"/></g>
      <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="an-hit"/></svg><div class="an-tip" hidden></div>`;
    const svg = $('svg', box), tip = $('.an-tip', box), g = $('.an-hover', box);
    const show = (ev) => {
      const pt = svg.getBoundingClientRect();
      const px = ((ev.clientX - pt.left) / pt.width) * W;
      const i = Math.max(0, Math.min(data.length - 1, Math.round(((px - m.l) / iw) * (data.length - 1))));
      const d = data[i];
      g.setAttribute('visibility', 'visible');
      $('.an-cross', g).setAttribute('x1', x(i)); $('.an-cross', g).setAttribute('x2', x(i));
      $('.an-p1', g).setAttribute('cx', x(i)); $('.an-p1', g).setAttribute('cy', y(d.views));
      $('.an-p2', g).setAttribute('cx', x(i)); $('.an-p2', g).setAttribute('cy', y(d.visitors));
      tip.hidden = false;
      tip.innerHTML = `<b>${new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric' })}</b><span><i style="background:#5a8a3a"></i>Visitors ${d.visitors.toLocaleString()}</span><span><i style="background:#2f6fb5"></i>Page views ${d.views.toLocaleString()}</span>`;
      const left = (x(i) / W) * pt.width;
      tip.style.left = `${Math.min(pt.width - tip.offsetWidth - 4, Math.max(4, left + 12))}px`;
    };
    $('.an-hit', box).addEventListener('pointermove', show);
    $('.an-hit', box).addEventListener('pointerdown', show);
    $('.an-hit', box).addEventListener('pointerleave', () => { g.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  }

  /* ---------------- Colors ---------------- */
  async function colorsView() {
    view.innerHTML = 'Loading…';
    const { vars, colors } = await api('/admin/api/theme');
    const cur = Object.fromEntries(vars.map((x) => [x.v, (colors[x.v] || x.def).toLowerCase()]));
    const groups = [...new Set(vars.map((x) => x.group))];
    view.innerHTML = `<h1>Colors</h1><p class="sub">Pick the colours used across the public site. The preview changes straight away; visitors see nothing until you save.</p>
      <div class="colors-layout">
        <div class="colors-list">
          ${groups.map((g) => `<div class="card"><h2>${esc(g)}</h2>${vars.filter((x) => x.group === g).map((x) => `
            <div class="color-row" data-v="${x.v}">
              <input type="color" value="${cur[x.v]}" aria-label="${esc(x.label)}">
              <input type="text" class="hex" value="${cur[x.v]}" maxlength="7" spellcheck="false" aria-label="${esc(x.label)} hex code">
              <span class="color-label">${esc(x.label)}</span>
              <button type="button" class="linklike reset" title="Back to the original ${x.def}">Reset</button>
            </div>`).join('')}</div>`).join('')}
          <div class="actions sticky-actions">
            <button class="btn primary" id="c-save" type="button">Save colours</button>
            <button class="btn" id="c-reset-all" type="button">Reset all to the originals</button>
          </div>
        </div>
        <div class="colors-preview"><iframe id="c-frame" src="/" title="Preview of the site"></iframe></div>
      </div>`;
    const frame = $('#c-frame');
    const paint = (v, val) => { try { frame.contentDocument.documentElement.style.setProperty(v, val); } catch {} };
    frame.addEventListener('load', () => Object.entries(cur).forEach(([v, val]) => paint(v, val)));
    const defOf = (v) => vars.find((x) => x.v === v).def.toLowerCase();
    const set = (row, val) => {
      const v = row.dataset.v;
      cur[v] = val.toLowerCase();
      row.querySelector('input[type=color]').value = cur[v];
      row.querySelector('.hex').value = cur[v];
      paint(v, cur[v]);
      dirty = true;
    };
    $$('.color-row').forEach((row) => {
      row.querySelector('input[type=color]').addEventListener('input', (e) => set(row, e.target.value));
      row.querySelector('.hex').addEventListener('input', (e) => { const val = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(val)) set(row, val); });
      row.querySelector('.reset').addEventListener('click', () => set(row, defOf(row.dataset.v)));
    });
    $('#c-reset-all').addEventListener('click', () => {
      if (!confirm('Put every colour back to the original? Nothing is saved until you press Save.')) return;
      $$('.color-row').forEach((row) => set(row, defOf(row.dataset.v)));
    });
    $('#c-save').addEventListener('click', async () => {
      const changed = Object.fromEntries(vars.filter((x) => cur[x.v] !== defOf(x.v)).map((x) => [x.v, cur[x.v]]));
      try { await api('/admin/api/theme', { method: 'PUT', body: { colors: changed } }); dirty = false; toast('Colours saved'); } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- Email template ---------------- */
  async function emailTemplateView() {
    view.innerHTML = 'Loading…';
    const { template, defaults, testAddress, logo } = await api('/admin/api/email-template');
    const t = { ...template };
    const COLORS = [['header_bg', 'Header background'], ['header_text', 'Header text'], ['stripe', 'Stripe under the header'], ['page_bg', 'Around the email'],
      ['card_bg', 'Email background'], ['text', 'Text'], ['heading', 'Post titles and headings'], ['label', 'Post type and date'], ['link', 'Links'],
      ['button_bg', 'Buttons'], ['button_text', 'Button text']];
    const field = (k, label, opts = {}) => `<div class="field"><label for="et-${k}">${label}</label>${opts.area
      ? `<textarea id="et-${k}" data-k="${k}" rows="${opts.rows || 3}" placeholder="${esc(opts.ph || '')}">${esc(t[k] || '')}</textarea>`
      : `<input id="et-${k}" data-k="${k}" value="${esc(t[k] ?? '')}" placeholder="${esc(opts.ph || '')}" ${opts.type ? `type="${opts.type}"` : ''} ${opts.min != null ? `min="${opts.min}" max="${opts.max}"` : ''}>`}${opts.hint ? `<div class="hint">${opts.hint}</div>` : ''}</div>`;
    view.innerHTML = `<h1>Email template</h1><p class="sub">How the update emails look and read. The preview uses your latest posts; nothing changes for followers until you save.</p>
      <div class="colors-layout et-layout">
        <form class="colors-list" id="et-form" autocomplete="off">
          <div class="card"><h2>Header</h2>
            <label class="check"><input type="radio" name="et-head" value="title" ${t.header_image ? '' : 'checked'}> Site name as text</label>
            <label class="check"><input type="radio" name="et-head" value="image" ${t.header_image ? 'checked' : ''}> An image (your logo or a banner)</label>
            <div id="et-img-box" ${t.header_image ? '' : 'hidden'} style="margin-top:12px">
              <div class="et-img-row"><img id="et-img-prev" alt="" src="${esc(t.header_image || '')}">
                <div><button type="button" class="btn small" id="et-upload">Upload image</button> ${logo ? '<button type="button" class="btn small" id="et-logo">Use the site logo</button>' : ''}
                <input type="file" id="et-file" accept="image/*" hidden></div></div>
              <div class="field" style="margin-top:12px"><label for="et-header_image_width">Image width: <span id="et-w">${t.header_image_width}</span> px</label>
                <input type="range" id="et-header_image_width" data-k="header_image_width" min="80" max="560" step="10" value="${t.header_image_width}"></div>
              <div class="hint">Some email programs (older Outlook) don't show WebP images; uploads are converted to JPG for email automatically.</div>
            </div>
          </div>
          <div class="card"><h2>Colours</h2>${COLORS.map(([k, label]) => `
            <div class="color-row" data-k="${k}"><input type="color" value="${t[k]}" aria-label="${label}"><input type="text" class="hex" value="${t[k]}" maxlength="7" spellcheck="false" aria-label="${label} hex code">
            <span class="color-label">${label}</span><button type="button" class="linklike reset" title="Back to ${defaults[k]}">Reset</button></div>`).join('')}
            <div class="field" style="margin-top:14px"><label for="et-font">Typeface</label><select id="et-font" data-k="font">
              <option value="serif" ${t.font === 'serif' ? 'selected' : ''}>Serif (Georgia) — closest to the site</option><option value="sans" ${t.font === 'sans' ? 'selected' : ''}>Sans serif (Helvetica/Arial)</option></select>
              <div class="hint">Email programs can only use fonts already on the reader's device, so the site's Goudy typeface can't be used.</div></div>
          </div>
          <div class="card"><h2>Daily email</h2>
            ${field('daily_subject', 'Subject line', { hint: 'Fill-ins: <code>{site}</code>, <code>{first}</code> (title of the newest post), <code>{more}</code> (“and 2 more”), <code>{count}</code>, <code>{posts}</code> (post/posts).' })}
            ${field('daily_intro', 'Opening text', { area: true })}
          </div>
          <div class="card"><h2>Weekly email</h2>
            ${field('weekly_subject', 'Subject line', { hint: 'Same fill-ins as the daily email.' })}
            ${field('weekly_intro', 'Opening text', { area: true })}
          </div>
          <div class="card"><h2>Posts in the email</h2>
            <label class="check"><input type="checkbox" id="et-show_images" data-k="show_images" ${t.show_images ? 'checked' : ''}> Show each post's picture</label>
            ${field('excerpt_length', 'Text shown from each post (characters)', { type: 'number', min: 0, max: 2000, hint: '0 shows titles only. Longer posts end with “…”.' })}
            <div class="row">${field('label_video', 'Video link')}${field('label_dispatch', 'Note link')}${field('label_article', 'Article link')}</div>
          </div>
          <div class="card"><h2>Closing</h2>
            ${field('sign_off', 'Sign-off after the posts', { area: true, rows: 3, ph: 'e.g. Thank you for following along. — The Author' })}
            ${field('footer_note', 'Note in the small print', { area: true, rows: 2, hint: 'Shown above the unsubscribe links in every update and announcement.' })}
          </div>
          <div class="actions sticky-actions">
            <button class="btn primary" id="et-save" type="button">Save template</button>
            <button class="btn" id="et-reset" type="button">Reset to the original</button>
          </div>
        </form>
        <div class="et-preview">
          <div class="et-tabs" role="tablist">${[['daily', 'Daily'], ['weekly', 'Weekly'], ['announcement', 'Announcement'], ['confirm', 'Confirmation']].map(([k, l], i) =>
            `<button type="button" class="btn small${i === 0 ? ' primary' : ''}" data-kind="${k}">${l}</button>`).join('')}
            <span class="et-size"><button type="button" class="btn small primary" data-w="100%">Computer</button><button type="button" class="btn small" data-w="390px">Phone</button></span></div>
          <div class="et-subject"><span>Subject</span> <b id="et-subj"></b></div>
          <div class="et-frame-wrap"><iframe id="et-frame" title="Email preview" sandbox="allow-same-origin"></iframe></div>
          <div class="et-test"><input type="email" id="et-to" placeholder="Send a test to…" value="${esc(testAddress || '')}"><button type="button" class="btn small" id="et-send">Send test</button></div>
        </div>
      </div>`;

    let kind = 'daily', timer = null;
    const frame = $('#et-frame');
    async function preview() {
      try {
        const r = await api('/admin/api/email-template/preview', { method: 'POST', body: { template: t, kind } });
        $('#et-subj').textContent = r.subject;
        const y = frame.contentWindow ? frame.contentWindow.scrollY : 0;
        frame.srcdoc = r.html;
        frame.onload = () => { try { frame.contentWindow.scrollTo(0, y); frame.contentDocument.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())); } catch {} };
      } catch (err) { toast(err.message, true); }
    }
    const changed = () => { dirty = true; clearTimeout(timer); timer = setTimeout(preview, 250); };

    $$('#et-form [data-k]:not(.color-row)').forEach((inp) => inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      t[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' || inp.type === 'range' ? Number(inp.value) : inp.value;
      if (k === 'header_image_width') $('#et-w').textContent = inp.value;
      changed();
    }));
    $$('#et-form [data-k]:not(.color-row)').forEach((inp) => { if (inp.tagName === 'SELECT' || inp.type === 'checkbox') inp.addEventListener('change', () => inp.dispatchEvent(new Event('input'))); });
    $$('.color-row[data-k]').forEach((row) => {
      const k = row.dataset.k;
      const set = (v) => { t[k] = v.toLowerCase(); row.querySelector('input[type=color]').value = t[k]; row.querySelector('.hex').value = t[k]; changed(); };
      row.querySelector('input[type=color]').addEventListener('input', (e) => set(e.target.value));
      row.querySelector('.hex').addEventListener('input', (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value.trim())) set(e.target.value.trim()); });
      row.querySelector('.reset').addEventListener('click', () => set(defaults[k]));
    });
    const setImage = (src) => { t.header_image = src; $('#et-img-prev').src = src; changed(); };
    $$('input[name=et-head]').forEach((r) => r.addEventListener('change', () => {
      const img = r.value === 'image' && r.checked;
      $('#et-img-box').hidden = !img;
      if (!img) { t.header_image = ''; changed(); } else if (!t.header_image && logo) setImage(logo);
    }));
    $('#et-logo')?.addEventListener('click', () => setImage(logo));
    $('#et-upload').addEventListener('click', () => $('#et-file').click());
    $('#et-file').addEventListener('change', async (e) => {
      if (!e.target.files.length) return;
      try { const [f] = await uploadFiles(e.target.files); setImage(f.src); } catch (err) { toast(err.message, true); }
      e.target.value = '';
    });
    $$('.et-tabs [data-kind]').forEach((b) => b.addEventListener('click', () => {
      kind = b.dataset.kind; $$('.et-tabs [data-kind]').forEach((x) => x.classList.toggle('primary', x === b)); preview();
    }));
    $$('.et-size [data-w]').forEach((b) => b.addEventListener('click', () => {
      frame.style.width = b.dataset.w; $$('.et-size [data-w]').forEach((x) => x.classList.toggle('primary', x === b));
    }));
    $('#et-save').addEventListener('click', async () => {
      try { await api('/admin/api/email-template', { method: 'PUT', body: { template: t } }); dirty = false; toast('Email template saved'); } catch (err) { toast(err.message, true); }
    });
    $('#et-reset').addEventListener('click', () => {
      if (!confirm('Put the email template back to the original? Nothing is saved until you press Save.')) return;
      Object.assign(t, defaults);
      dirty = true;
      emailTemplateViewRefill();
    });
    function emailTemplateViewRefill() {
      $$('#et-form [data-k]:not(.color-row)').forEach((inp) => { const k = inp.dataset.k; if (inp.type === 'checkbox') inp.checked = !!t[k]; else inp.value = t[k]; });
      $$('.color-row[data-k]').forEach((row) => { const k = row.dataset.k; row.querySelector('input[type=color]').value = t[k]; row.querySelector('.hex').value = t[k]; });
      $$('input[name=et-head]').forEach((r) => { r.checked = (r.value === 'image') === !!t.header_image; });
      $('#et-img-box').hidden = !t.header_image; $('#et-w').textContent = t.header_image_width;
      preview();
    }
    $('#et-send').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await api('/admin/api/email-template/test', { method: 'POST', body: { to: $('#et-to').value, template: t, kind } }); toast(`Test sent to ${$('#et-to').value}`); } catch (err) { toast(err.message, true); }
      e.target.disabled = false;
    });
    preview();
  }

  /* ---------------- Storage ---------------- */
  const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(0, Math.round(n / 1e3))} KB`);
  async function storageView() {
    view.innerHTML = 'Loading…';
    const st = await api('/admin/api/storage');
    const used = st.disk ? st.disk.total - st.disk.free : 0;
    const pct = st.disk ? Math.round((used / st.disk.total) * 100) : 0;
    view.innerHTML = `<h1>Storage</h1><p class="sub">How much space the site uses, and tools to keep it lean.</p>
      <div class="stats">
        <div class="stat"><b>${mb(st.images.bytes)}</b><span>Images (${st.images.files} files, all sizes)</span></div>
        <div class="stat"><b>${mb(st.database.bytes)}</b><span>Database (posts, comments, followers)</span></div>
        <div class="stat ${st.unused.files ? '' : 'muted'}"><b>${mb(st.unused.bytes)}</b><span>Unused images (${st.unused.files} files)</span></div>
        ${st.disk ? `<div class="stat"><b>${mb(st.disk.free)}</b><span>Free on the server (of ${mb(st.disk.total)})</span></div>` : ''}
      </div>
      ${st.disk ? `<div class="card"><h2>Server disk</h2><div class="diskbar"><div style="width:${pct}%" class="${pct > 85 ? 'danger' : pct > 70 ? 'warn' : ''}"></div></div>
        <p class="hint">${pct}% used. ${pct > 85 ? '<strong>Running low.</strong> Delete unused images, or add disk space with your hosting provider.' : 'Plenty of room.'} This includes everything on the server, not only Old World.</p></div>` : ''}

      <div class="card"><h2>Image sizes</h2>
        <p>New uploads are converted automatically: a full-size copy (up to 3,000 pixels), plus 1,600- and 640-pixel versions so phones and smaller screens download less, and a JPG for emails and social previews. Location and camera data are removed.</p>
        ${st.toOptimize ? `<p><strong>${st.toOptimize} image${st.toOptimize === 1 ? '' : 's'} uploaded earlier ${st.toOptimize === 1 ? 'has' : 'have'} not been converted yet.</strong> Converting makes them load faster and usually saves a lot of space. Posts are updated automatically.</p>
          <div class="actions"><button class="btn primary" id="s-opt" type="button">Convert older images</button><span id="s-opt-msg" class="hint"></span></div>`
        : '<p class="status-ok">All images are converted.</p>'}
        <label class="check" style="margin-top:14px"><input type="checkbox" id="s-keep" ${st.keepOriginals ? 'checked' : ''}> Also keep the untouched original of each upload ${st.originals.bytes ? `(currently ${mb(st.originals.bytes)})` : ''}</label>
        <div class="hint">Off by default to save space. Keep your print-resolution masters on your own computer.</div>
      </div>

      <div class="card"><h2>Unused images</h2>
        <p>Images that nothing on the site uses any more, for example from deleted posts, replaced header art or removed page art. Images from the last 24 hours are left alone in case they belong to a post you're still writing.</p>
        ${st.unused.files ? `<details><summary>${st.unused.files} file${st.unused.files === 1 ? '' : 's'}, ${mb(st.unused.bytes)}</summary><ul class="filelist">${st.unused.list.map((f) => `<li>${esc(f.name)} <span class="muted">${mb(f.size)}</span></li>`).join('')}</ul></details>
          <div class="actions" style="margin-top:12px"><button class="btn danger" id="s-clean" type="button">Delete unused images</button></div>
          <p class="hint">Deleted images stay in the nightly backups for 14 days, so a mistake can be undone.</p>`
        : '<p class="status-ok">No unused images.</p>'}
      </div>

      <div class="card"><h2>Backups</h2>
        <p>Every night the server saves a copy of the database (kept 30 days) and a snapshot of the images (kept 14 days). Image snapshots are made of links to the same files, so unchanged images take no extra space.</p>
        <p>To keep a copy away from the server, add an Amazon S3 bucket as <code>BACKUP_BUCKET</code> in <code>/etc/oldworld.env</code>. Only new images are uploaded each night.</p>
      </div>`;
    $('#s-keep').addEventListener('change', async (e) => { await api('/admin/api/settings', { method: 'PUT', body: { keep_original_uploads: e.target.checked } }); toast('Saved'); });
    $('#s-opt')?.addEventListener('click', async (e) => {
      const btn = e.target; btn.disabled = true;
      const msg = $('#s-opt-msg'); let saved = 0, done = 0;
      try {
        for (;;) {
          msg.textContent = `Converting… ${done} done`;
          const r = await api('/admin/api/storage/optimize', { method: 'POST' });
          done += r.done; saved += r.saved;
          if (!r.remaining || !r.done) break;
        }
        toast(`Converted ${done} images, saving ${mb(saved)}`);
      } catch (err) { toast(err.message, true); }
      storageView();
    });
    $('#s-clean')?.addEventListener('click', async () => {
      if (!confirm(`Delete ${st.unused.files} unused images (${mb(st.unused.bytes)})? They stay in the backups for 14 days.`)) return;
      const r = await api('/admin/api/storage/cleanup', { method: 'POST' });
      toast(`Deleted ${r.files} files, freeing ${mb(r.bytes)}`); storageView();
    });
  }

  /* ---------------- Feature requests ---------------- */
  let reqFilter = 'new';
  async function requestsView() {
    view.innerHTML = 'Loading…';
    const d = await api(`/admin/api/requests?status=${reqFilter}`);
    const tabs = [['new', 'New'], ['planned', 'Planned'], ['done', 'Done'], ['declined', 'Not planned'], ['all', 'All']];
    view.innerHTML = `<h1>Feature requests</h1><p class="sub">Ideas visitors sent with “Request a feature” in the site's footer.</p>
      <div class="tabs">${tabs.map(([k, l]) => `<button type="button" class="tab${k === reqFilter ? ' on' : ''}" data-f="${k}">${l}${k !== 'all' ? ` <span class="nav-count">${d.counts[k] || ''}</span>` : ''}</button>`).join('')}</div>
      <div class="req-list">${d.requests.length ? d.requests.map((r) => `
        <div class="mod req" data-id="${r.id}">
          <div class="req-head"><b>${esc(r.name || 'Anonymous')}</b>${r.member_id ? ' <span class="pill">follower</span>' : ''} <span class="hint">${fmt(r.created_at)}</span>
            <span class="pill req-status req-${r.status}">${esc(d.statuses[r.status])}</span></div>
          <p class="req-body">${esc(r.body)}</p>
          <div class="req-tools">
            <select class="req-set" aria-label="Status">${Object.entries(d.statuses).map(([k, l]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <input class="req-note" placeholder="Private note (only you see this)" value="${esc(r.note || '')}">
            <button type="button" class="btn small req-save">Save</button>
            <button type="button" class="btn small danger req-del">Delete</button>
          </div>
        </div>`).join('') : '<div class="empty">Nothing here.</div>'}</div>`;
    $$('[data-f]').forEach((b) => b.addEventListener('click', () => { reqFilter = b.dataset.f; requestsView(); }));
    $$('.req').forEach((card) => {
      const id = card.dataset.id;
      const save = async () => {
        try { await api(`/admin/api/requests/${id}`, { method: 'PUT', body: { status: $('.req-set', card).value, note: $('.req-note', card).value } }); toast('Saved'); refreshRequestCount(); requestsView(); } catch (err) { toast(err.message, true); }
      };
      $('.req-save', card).addEventListener('click', save);
      $('.req-set', card).addEventListener('change', save);
      $('.req-del', card).addEventListener('click', async () => {
        if (!confirm('Delete this request?')) return;
        await api(`/admin/api/requests/${id}`, { method: 'DELETE' }); toast('Deleted'); refreshRequestCount(); requestsView();
      });
    });
  }
  function refreshRequestCount() { api('/admin/api/requests/count').then((r) => { $('#nav-req').textContent = r.new || ''; }).catch(() => {}); }

  /* ---------------- Notifications ---------------- */
  async function notificationsView() {
    view.innerHTML = 'Loading…';
    const d = await api('/admin/api/push');
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    let reg = null, sub = null, mine = { on: false, admin: false };
    if (supported) {
      try {
        reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await navigator.serviceWorker.ready;
        sub = await reg.pushManager.getSubscription();
        if (sub) mine = await api('/admin/api/push/device/state', { method: 'POST', body: { endpoint: sub.endpoint } });
      } catch { /* shown below */ }
    }
    const checks = (group, topics, values) => Object.entries(topics).map(([k, label]) =>
      `<label class="check"><input type="checkbox" data-group="${group}" value="${k}" ${values[k] ? 'checked' : ''}> ${esc(label)}</label>`).join('');
    const deviceCard = !supported
      ? `<p>${isIOS && !(matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'On iPhone and iPad, open the back end from the Old World app on your Home Screen (menu → Back end) to turn on alerts there.' : 'This browser doesn’t support notifications.'}</p>`
      : mine.admin
        ? `<p class="status-ok"><b>On for this device.</b></p><div class="actions"><button type="button" class="btn" id="n-test">Send a test notification</button><button type="button" class="btn danger" id="n-off">Turn off on this device</button></div>`
        : `<p>Turn on alerts on this device to get the alerts ticked above.</p><div class="actions"><button type="button" class="btn primary" id="n-on">Turn on alerts on this device</button></div>`;
    const st = d.stats;
    view.innerHTML = `<h1>Notifications</h1><p class="sub">App notifications for followers' phones and computers, and alerts for you.</p>
      <div class="stats an-tiles">
        <div class="stat"><b>${st.devices}</b><span>Devices with notifications on</span></div>
        ${Object.entries(d.visitorTopics).map(([k, label]) => `<div class="stat"><b>${st.byTopic[k] || 0}</b><span>${esc(label)}</span></div>`).join('')}
      </div>
      <div class="card"><h2>Your alerts</h2>
        <p class="hint">Sent to the devices where you turn alerts on (your phone's Old World app, for example). Tapping an alert opens the back end.</p>
        <div class="n-checks">${checks('admin', d.adminTopics, d.settings.admin)}</div>
        <h3 style="margin-top:16px">This device</h3>${deviceCard}
        ${st.adminDevices.length ? `<p class="hint">Alerts are on for: ${st.adminDevices.map(esc).join(', ')}.</p>` : ''}
      </div>
      <div class="card"><h2>What followers can choose</h2>
        <p class="hint">Visitors pick from these on each device (menu → Notifications). Turning one off stops it for everyone.</p>
        <div class="n-checks">${checks('offered', d.visitorTopics, d.settings.offered)}</div>
        <p class="hint">New posts are announced once, when they're published (scheduled posts when their time comes). Announcements are sent from <a href="#/email">Email &amp; announcements</a>.</p>
      </div>
      <div class="actions"><button type="button" class="btn primary" id="n-save">Save</button></div>`;
    $$('[data-group]').forEach((i) => i.addEventListener('change', () => { dirty = true; }));
    $('#n-save').addEventListener('click', async () => {
      const pick = (g) => Object.fromEntries($$(`[data-group="${g}"]`).map((i) => [i.value, i.checked]));
      try { await api('/admin/api/push', { method: 'PUT', body: { offered: pick('offered'), admin: pick('admin') } }); dirty = false; toast('Notification settings saved'); } catch (err) { toast(err.message, true); }
    });
    $('#n-on')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications weren’t allowed for this site. Allow them in the browser or phone settings.');
        const b64 = d.key; const pad = '='.repeat((4 - (b64.length % 4)) % 4);
        const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
        const s = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
        await api('/admin/api/push/device', { method: 'POST', body: { subscription: s.toJSON() } });
        toast('Alerts are on for this device'); notificationsView();
      } catch (err) { toast(err.message, true); e.target.disabled = false; }
    });
    $('#n-off')?.addEventListener('click', async () => { await api('/admin/api/push/device/off', { method: 'POST', body: { endpoint: sub.endpoint } }); toast('Alerts turned off for this device'); notificationsView(); });
    $('#n-test')?.addEventListener('click', async () => {
      try { const r = await api('/admin/api/push/test', { method: 'POST', body: { endpoint: sub.endpoint } }); toast(r.sent ? 'Test notification sent' : 'The test couldn’t be delivered', !r.sent); } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- Security log ---------------- */
  let secFilter = 'all';
  async function securityView() {
    view.innerHTML = 'Loading…';
    const d = await api(`/admin/api/security?filter=${secFilter}`);
    const countryName = (() => { let dn = null; try { dn = new Intl.DisplayNames(undefined, { type: 'region' }); } catch {} return (c) => { try { return (dn && dn.of(c)) || c; } catch { return c; } }; })();
    view.innerHTML = `<h1>Security log</h1><p class="sub">Every sign-in to the back end, failed attempts, lockouts and important changes, kept for 180 days.</p>
      <div class="stats an-tiles">
        <div class="stat"><b>${d.last30.signins}</b><span>Sign-ins in the last 30 days</span></div>
        <div class="stat"><b>${d.last30.failed}</b><span>Failed attempts in the last 30 days</span></div>
        <div class="stat"><b>${d.last30.locked}</b><span>Lockouts in the last 30 days</span></div>
      </div>
      <div class="card"><h2>Email alerts</h2>
        <p>You'll get an email when someone signs in from a device that hasn't been used before, or with a recovery code, and when sign-in is locked after repeated failed attempts.</p>
        ${d.mailReady ? '' : '<p class="status-off">Email sending isn’t set up on the server, so alerts can’t be sent yet.</p>'}
        <div class="an-link"><input id="sec-email" type="email" placeholder="Your email address" value="${esc(d.alertEmail || '')}"><button type="button" class="btn small primary" id="sec-save">Save</button></div>
      </div>
      <div class="actions" style="margin:0 0 12px"><button type="button" class="btn small${secFilter === 'all' ? ' primary' : ''}" data-f="all">Everything</button><button type="button" class="btn small${secFilter === 'warnings' ? ' primary' : ''}" data-f="warnings">Only warnings</button></div>
      ${d.rows.length ? `<table class="list sec-list"><thead><tr><th>When</th><th>What happened</th><th>Device</th><th>Where</th><th>Address</th></tr></thead><tbody>${d.rows.map((r) => `
        <tr class="${r.warn ? 'sec-warn' : ''}"><td class="nowrap">${new Date(r.ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
        <td>${r.warn ? '<span class="sec-flag" aria-label="Warning">⚠</span> ' : ''}${esc(r.label)}${r.detail ? `<div class="hint">${esc(r.detail)}</div>` : ''}</td>
        <td>${esc(r.device)}</td><td>${r.country ? esc(countryName(r.country)) : '<span class="hint">—</span>'}</td><td class="sec-ip">${esc(r.ip)}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">Nothing recorded yet.</div>'}
      <p class="hint" style="margin-top:14px">Countries appear once CloudFront passes on visitors' countries (see the Analytics page).</p>`;
    $$('[data-f]').forEach((b) => b.addEventListener('click', () => { secFilter = b.dataset.f; securityView(); }));
    $('#sec-save').addEventListener('click', async () => {
      try { await api('/admin/api/security/alert-email', { method: 'PUT', body: { email: $('#sec-email').value } }); toast('Alert address saved'); } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- Two-step sign-in ---------------- */
  const codesBlock = (codes) => `<div class="tfa-codes"><ol>${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
    <div class="actions"><button type="button" class="btn small" id="tfa-copy">Copy</button><button type="button" class="btn small" id="tfa-dl">Download</button></div>
    <p class="hint">Each recovery code works once, if you ever can't use your phone. Keep them somewhere safe and separate from your phone, such as a password manager or on paper. They won't be shown again.</p></div>`;
  function wireCodes(box, codes) {
    $('#tfa-copy', box).addEventListener('click', async () => { try { await navigator.clipboard.writeText(codes.join('\n')); toast('Recovery codes copied'); } catch { toast('Copy failed: select and copy them instead', true); } });
    $('#tfa-dl', box).addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([`Old World back-end recovery codes (each works once)\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
      a.download = 'oldworld-recovery-codes.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  async function twoFactorCard() {
    const box = $('#tfa');
    if (!box) return;
    const st = await api('/admin/api/2fa');
    if (!st.enabled) {
      box.innerHTML = `<p>Off. Turn it on so that signing in also needs a 6-digit code from an app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy or similar). Then a stolen or guessed password isn't enough to get in.</p>
        <button type="button" class="btn primary" id="tfa-start">Set up two-step sign-in</button>`;
      $('#tfa-start').addEventListener('click', async () => {
        const r = await api('/admin/api/2fa/setup', { method: 'POST' });
        box.innerHTML = `<ol class="tfa-steps"><li>Open your authenticator app and add an account (usually a <b>+</b> button), then scan this code.
            <div class="tfa-qr">${r.qr}</div>
            <details><summary>Can't scan it? Type this key instead</summary><code class="tfa-key">${esc(r.secret)}</code></details>
            <a class="btn small tfa-applink" href="${esc(r.uri)}">On this phone? Open in authenticator app</a></li>
          <li>Enter the 6-digit code the app shows:
            <div class="tfa-confirm"><input id="tfa-code" inputmode="numeric" autocomplete="one-time-code" placeholder="123 456" maxlength="7"><button type="button" class="btn primary" id="tfa-ok">Turn on</button></div></li></ol>
          <button type="button" class="linklike" id="tfa-cancel">Cancel</button>`;
        $('#tfa-code').focus();
        $('#tfa-cancel').addEventListener('click', twoFactorCard);
        const confirmIt = async () => {
          try {
            const c = await api('/admin/api/2fa/confirm', { method: 'POST', body: { code: $('#tfa-code').value } });
            box.innerHTML = `<p class="status-ok"><b>Two-step sign-in is on.</b> From now on you'll be asked for a code after your password.</p>
              <h3>Your recovery codes</h3>${codesBlock(c.recoveryCodes)}<button type="button" class="btn" id="tfa-done">I've saved them</button>`;
            wireCodes(box, c.recoveryCodes);
            $('#tfa-done').addEventListener('click', twoFactorCard);
          } catch (err) { toast(err.message, true); }
        };
        $('#tfa-ok').addEventListener('click', confirmIt);
        $('#tfa-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmIt(); } });
      });
      return;
    }
    box.innerHTML = `<p class="status-ok"><b>On</b>${st.since ? ` since ${new Date(st.since).toLocaleDateString()}` : ''}. ${st.recoveryLeft} recovery code${st.recoveryLeft === 1 ? '' : 's'} left.</p>
      <p class="hint">To make new recovery codes or turn this off, enter your password and a current code.</p>
      <div class="row"><div class="field"><label for="tfa-pw">Password</label><input id="tfa-pw" type="password" autocomplete="current-password"></div>
        <div class="field"><label for="tfa-c">Code from the app</label><input id="tfa-c" inputmode="numeric" autocomplete="one-time-code" maxlength="14"></div></div>
      <div class="actions"><button type="button" class="btn" id="tfa-new">Make new recovery codes</button><button type="button" class="btn danger" id="tfa-off">Turn off two-step sign-in</button></div>
      <div id="tfa-out"></div>`;
    const creds = () => ({ password: $('#tfa-pw').value, code: $('#tfa-c').value });
    $('#tfa-new').addEventListener('click', async () => {
      try {
        const r = await api('/admin/api/2fa/recovery', { method: 'POST', body: creds() });
        $('#tfa-out').innerHTML = `<h3>New recovery codes</h3><p class="hint">The old ones no longer work.</p>${codesBlock(r.recoveryCodes)}`;
        wireCodes($('#tfa-out'), r.recoveryCodes);
      } catch (err) { toast(err.message, true); }
    });
    $('#tfa-off').addEventListener('click', async () => {
      if (!confirm('Turn off two-step sign-in? Your password alone will be enough to sign in.')) return;
      try { await api('/admin/api/2fa/disable', { method: 'POST', body: creds() }); toast('Two-step sign-in turned off'); twoFactorCard(); } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- Settings ---------------- */
  async function settingsView() {
    view.innerHTML = 'Loading…';
    const { settings: s, demoPosts } = await api('/admin/api/settings');
    const [fx, fy] = (s.header_focus || '50% 50%').split(' ').map((v) => parseFloat(v));
    view.innerHTML = `<h1>Settings</h1><p class="sub">Site-wide content and options.</p>
    <form id="settings-form">
      <div class="card"><h2>Progress bar</h2>
        <div class="row">
          <div class="field"><label for="s-plabel">Label</label><input id="s-plabel" value="${esc(s.progress_label)}"></div>
          <div class="field"><label for="s-pnum">Percentage</label>
            <div class="range-row"><input type="range" id="s-prange" min="0" max="100" step="0.5" value="${s.progress_percent}"><input type="number" id="s-pnum" min="0" max="100" step="0.1" value="${s.progress_percent}"></div>
            <div class="progress-preview"><div id="s-pprev" style="width:${s.progress_percent}%"></div></div></div>
        </div>
        <label class="check"><input type="checkbox" id="s-pvis" ${s.progress_visible ? 'checked' : ''}> Show the progress bar</label>
      </div>

      <div class="card"><h2>Header</h2>
        <div class="field"><span class="label">Header artwork</span><img class="header-preview" id="s-hprev" alt="">
          <div class="actions" style="margin-top:10px"><button type="button" class="btn small" id="s-hup">Upload new artwork</button><button type="button" class="btn small" id="s-hreset">Use placeholder</button>
          <input type="file" id="s-hfile" accept="image/*" hidden></div>
          <div class="hint">Use a large, wide image (at least 2400px across). It is cropped to fill the header.</div></div>
        <div class="row">
          <div class="field"><label for="s-hh">Header height (% of screen height)</label><div class="range-row"><input type="range" id="s-hh" min="15" max="100" value="${s.header_height}"><output id="s-hho">${s.header_height}%</output></div></div>
          <div class="field"><label for="s-fx">Focal point — horizontal</label><input type="range" id="s-fx" min="0" max="100" value="${fx}"></div>
          <div class="field"><label for="s-fy">Focal point — vertical</label><input type="range" id="s-fy" min="0" max="100" value="${fy}"></div>
        </div>
        <label class="check"><input type="checkbox" id="s-htext" ${s.header_show_text ? 'checked' : ''}> Show the logo and tagline over the artwork (turn off if the artwork already contains them)</label>
        <div class="field" style="margin-top:16px"><span class="label">Logo</span>
          <div class="logo-preview"><img id="s-lprev" alt=""></div>
          <div class="actions" style="margin-top:10px"><button type="button" class="btn small" id="s-lup">Upload new logo</button><button type="button" class="btn small" id="s-lreset">Use the Old World logo</button><button type="button" class="btn small" id="s-lnone">Show the title as text instead</button>
          <input type="file" id="s-lfile" accept="image/*" hidden></div>
          <div class="hint">A PNG or WebP with a transparent background works best.</div></div>
        <div class="field" style="margin-top:16px"><span class="label">Small logo</span>
          <div class="logo-preview small-logo-preview"><img id="s-slprev" alt=""><span id="s-slnone" class="hint">None: the site title is shown as text.</span></div>
          <div class="actions" style="margin-top:10px"><button type="button" class="btn small" id="s-slup">Upload small logo</button><button type="button" class="btn small" id="s-slremove">Use the title as text</button>
          <input type="file" id="s-slfile" accept="image/*" hidden></div>
          <div class="hint">Shown instead of the site title in the menu bar as you scroll down the feed, at the top of the back end, and on the email confirmation and settings pages. A short, wide PNG or WebP with a transparent background works best; it is shown about 30 pixels tall.</div></div>
        <div class="field"><label for="s-lalt">Logo alt text (read aloud by screen readers)</label><input id="s-lalt" value="${esc(s.logo_alt)}" style="max-width:320px"></div>
        <div class="row" style="margin-top:16px">
          <div class="field"><label for="s-title">Site title</label><input id="s-title" value="${esc(s.site_title)}"></div>
          <div class="field"><label for="s-tag">Tagline</label><input id="s-tag" value="${esc(s.tagline)}"></div>
        </div>
      </div>

      <div class="card"><h2>Profile shown next to posts</h2>
        <div class="profile-row">
          <img class="avatar-preview" id="s-aprev" alt="">
          <div style="flex:1;min-width:220px">
            <div class="field"><label for="s-aname">Name</label><input id="s-aname" value="${esc(s.author_name)}" style="max-width:320px"></div>
            <div class="actions"><button type="button" class="btn small" id="s-aup">Upload profile picture</button><button type="button" class="btn small" id="s-areset">Use the default</button>
            <input type="file" id="s-afile" accept="image/*" hidden></div>
            <div class="hint">Shown as a circle, so a square image works best.</div>
          </div>
        </div>
      </div>

      <div class="card"><h2>Countdown</h2>
        <p class="hint" style="margin-top:-6px">A countdown bar under the menu, for example until crowdfunding opens or closes. It only appears when switched on and given a date.</p>
        <label class="check"><input type="checkbox" id="s-cdon" ${s.countdown_enabled ? 'checked' : ''}> Show the countdown</label>
        <div class="row" style="margin-top:12px">
          <div class="field"><label for="s-cdlabel">Text before the clock</label><input id="s-cdlabel" value="${esc(s.countdown_label)}"></div>
          <div class="field"><label for="s-cddate">Count down to (your local time)</label><input id="s-cddate" type="datetime-local" value="${s.countdown_target ? toLocalInput(s.countdown_target) : ''}"></div>
        </div>
        <div class="row">
          <div class="field"><label for="s-cddone">Message when it reaches zero</label><input id="s-cddone" value="${esc(s.countdown_done_text)}" placeholder="e.g. Crowdfunding is live!"><div class="hint">Leave empty to hide the bar when time is up.</div></div>
          <div class="field"><label for="s-cdurl">Button link (optional)</label><input id="s-cdurl" type="url" value="${esc(s.countdown_link_url)}" placeholder="https://"></div>
          <div class="field"><label for="s-cdbtn">Button text</label><input id="s-cdbtn" value="${esc(s.countdown_link_label)}" placeholder="e.g. Back the project"></div>
        </div>
      </div>

      <div class="card"><h2>Menu</h2>
        <div class="row">
          <div class="field"><label for="s-menu">Main dropdown button label</label><input id="s-menu" value="${esc(s.main_menu_label)}"></div>
          <div class="field"><label for="s-gallabel">Page gallery button label</label><input id="s-gallabel" value="${esc(s.gallery_label)}"></div>
        </div>
        <div class="hint">The other menu labels are the page titles — edit them under <a href="#/pages">Menu pages</a>.</div>
      </div>

      <div class="card"><h2>Crowdfunding button</h2>
        <label class="check"><input type="checkbox" id="s-cfon" ${s.crowdfunding_enabled ? 'checked' : ''}> Crowdfunding is live (button becomes active)</label>
        <div class="row" style="margin-top:12px">
          <div class="field"><label for="s-cfmsg">Message shown while inactive</label><input id="s-cfmsg" value="${esc(s.crowdfunding_message)}"></div>
          <div class="field"><label for="s-cfurl">Campaign link (when live)</label><input id="s-cfurl" type="url" value="${esc(s.crowdfunding_url)}" placeholder="https://"></div>
        </div>
      </div>

      <div class="card"><h2>Support the Project — shop</h2>
        <div class="row">
          <div class="field"><label for="s-shoplabel">Text above the button</label><input id="s-shoplabel" value="${esc(s.shop_label)}"></div>
          <div class="field"><label for="s-shopbtn">Button text</label><input id="s-shopbtn" value="${esc(s.shop_button)}"></div>
        </div>
        <div class="field" style="margin:0"><label for="s-shopurl">Shop link</label><input id="s-shopurl" type="url" value="${esc(s.shop_url)}" placeholder="https://">
          <div class="hint">Until a link is set, the button shows as "coming soon".</div></div>
        <label class="check" style="margin-top:16px"><input type="checkbox" id="s-shopcar" ${s.shop_carousel_enabled !== false ? 'checked' : ''}> Show a carousel of products from the shop above the button</label>
        <div class="field" style="margin:10px 0 0"><label for="s-shopfeed">Read products from</label><input id="s-shopfeed" type="url" value="${esc(s.shop_feed_url || '')}" placeholder="https://yourshop.com">
          <div class="hint">The shop's web address. Products, pictures and prices are read from it automatically every few hours (Shopify, WooCommerce, Squarespace and most other shops work).</div></div>
        <div class="actions" style="margin-top:10px"><button class="btn small" type="button" id="s-shoprefresh">Check the shop now</button><span class="hint" id="s-shopstatus"></span></div>
      </div>

      <div class="card"><h2>Support the Project — other support link</h2>
        <p class="hint">An optional link under the shop button, for example to Ko-fi, Patreon or PayPal.</p>
        <div class="row">
          <div class="field"><label for="s-exturl">Alternative support link (optional)</label><input id="s-exturl" type="url" value="${esc(s.support_external_url)}" placeholder="e.g. Patreon, Ko-fi, PayPal"></div>
          <div class="field"><label for="s-extlabel">Alternative link label</label><input id="s-extlabel" value="${esc(s.support_external_label)}"></div>
        </div>
      </div>

      <div class="card"><h2>Post type names <small>— as shown in the feed and filters</small></h2>
        <div class="row">
          <div class="field"><label for="s-lv">Video posts</label><input id="s-lv" value="${esc(s.type_labels.video)}"></div>
          <div class="field"><label for="s-ld">Short posts (notes)</label><input id="s-ld" value="${esc(s.type_labels.dispatch)}"></div>
          <div class="field"><label for="s-la">Long-form posts</label><input id="s-la" value="${esc(s.type_labels.article)}"></div>
        </div>
      </div>

      <div class="card"><h2>Footer</h2><div class="field" style="margin:0"><input id="s-foot" value="${esc(s.footer_text)}"></div></div>

      <div class="sticky-actions actions"><button class="btn primary" type="submit">Save settings</button><div class="form-error" id="form-error"></div></div>
    </form>

    <div class="card" style="margin-top:28px"><h2>Two-step sign-in</h2><div id="tfa">Loading…</div></div>
    <div class="card"><h2>Account</h2>
      <form id="pw-form" class="row">
        <div class="field"><label for="pw-cur">Current password</label><input id="pw-cur" type="password" autocomplete="current-password"></div>
        <div class="field"><label for="pw-new">New password (10+ characters)</label><input id="pw-new" type="password" autocomplete="new-password" minlength="10"></div>
        <div class="field" style="align-self:end"><button class="btn" type="submit">Change password</button></div>
      </form>
    </div>
    ${demoPosts ? `<div class="card"><h2>Demo content</h2><p>${demoPosts} demo posts are in the feed.</p><button class="btn danger" id="del-demo">Delete all demo posts</button></div>` : ''}`;

    twoFactorCard();
    let logoImage = s.logo_image;
    let avatarImage = s.author_avatar;
    const lprev = $('#s-lprev');
    const showLogo = () => { lprev.hidden = !logoImage; lprev.src = logoImage || ''; $('#s-lnone').hidden = !logoImage; };
    showLogo();
    $('#s-lup').addEventListener('click', () => $('#s-lfile').click());
    $('#s-lreset').addEventListener('click', () => { logoImage = '/img/logo.webp'; markDirty(); showLogo(); });
    $('#s-lnone').addEventListener('click', () => { logoImage = ''; markDirty(); showLogo(); });
    $('#s-lfile').addEventListener('change', async (e) => {
      try { const [u] = await uploadFiles(e.target.files); logoImage = u.src; markDirty(); showLogo(); } catch (err) { toast(err.message, true); }
    });
    let smallLogo = s.small_logo_image || '';
    const showSmall = () => { $('#s-slprev').hidden = !smallLogo; $('#s-slprev').src = smallLogo; $('#s-slnone').hidden = !!smallLogo; $('#s-slremove').hidden = !smallLogo; };
    showSmall();
    $('#s-slup').addEventListener('click', () => $('#s-slfile').click());
    $('#s-slremove').addEventListener('click', () => { smallLogo = ''; markDirty(); showSmall(); });
    $('#s-slfile').addEventListener('change', async (e) => {
      try { const [u] = await uploadFiles(e.target.files); smallLogo = u.src; markDirty(); showSmall(); } catch (err) { toast(err.message, true); }
      e.target.value = '';
    });
    const showAvatar = () => { $('#s-aprev').src = avatarImage || '/img/avatar-default.png'; };
    showAvatar();
    $('#s-aup').addEventListener('click', () => $('#s-afile').click());
    $('#s-areset').addEventListener('click', () => { avatarImage = '/img/avatar-default.png'; markDirty(); showAvatar(); });
    $('#s-afile').addEventListener('change', async (e) => {
      try { const [u] = await uploadFiles(e.target.files); avatarImage = u.src; markDirty(); showAvatar(); } catch (err) { toast(err.message, true); }
    });

    let headerImage = s.header_image;
    const hprev = $('#s-hprev');
    const updateHeaderPrev = () => { hprev.src = headerImage; hprev.style.objectPosition = `${$('#s-fx').value}% ${$('#s-fy').value}%`; };
    updateHeaderPrev();
    $('#s-fx').addEventListener('input', updateHeaderPrev);
    $('#s-fy').addEventListener('input', updateHeaderPrev);
    $('#s-hh').addEventListener('input', (e) => { $('#s-hho').textContent = `${e.target.value}%`; });
    $('#s-hup').addEventListener('click', () => $('#s-hfile').click());
    $('#s-hreset').addEventListener('click', () => { headerImage = '/img/header-placeholder.webp'; markDirty(); updateHeaderPrev(); });
    $('#s-hfile').addEventListener('change', async (e) => {
      try { const [u] = await uploadFiles(e.target.files); headerImage = u.src; markDirty(); updateHeaderPrev(); } catch (err) { toast(err.message, true); }
    });
    const syncP = (v) => { $('#s-prange').value = v; $('#s-pnum').value = v; $('#s-pprev').style.width = `${v}%`; };
    $('#s-prange').addEventListener('input', (e) => syncP(e.target.value));
    $('#s-pnum').addEventListener('input', (e) => syncP(Math.min(100, Math.max(0, Number(e.target.value) || 0))));
    const shopStatus = (c) => {
      const when = c.updated_at ? new Date(c.updated_at).toLocaleString() : '';
      $('#s-shopstatus').textContent = c.products && c.products.length
        ? `${c.products.length} products found (${c.platform}), updated ${when}.${c.error ? ' Last check failed: ' + c.error : ''}`
        : (c.error || (c.source ? 'Not checked yet.' : 'Enter the shop address and save.'));
    };
    api('/admin/api/shop-products').then(shopStatus).catch(() => {});
    $('#s-shoprefresh').addEventListener('click', async (e) => {
      e.target.disabled = true; $('#s-shopstatus').textContent = 'Checking…';
      try { shopStatus(await api('/admin/api/shop-products/refresh', { method: 'POST' })); } catch (err) { toast(err.message, true); }
      e.target.disabled = false;
    });
    $('#settings-form').addEventListener('input', markDirty);

    $('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        progress_label: $('#s-plabel').value, progress_percent: Number($('#s-pnum').value), progress_visible: $('#s-pvis').checked,
        header_image: headerImage, header_height: Number($('#s-hh').value), header_focus: `${$('#s-fx').value}% ${$('#s-fy').value}%`,
        header_show_text: $('#s-htext').checked, site_title: $('#s-title').value, tagline: $('#s-tag').value,
        small_logo_image: smallLogo, logo_image: logoImage, logo_alt: $('#s-lalt').value, author_avatar: avatarImage, author_name: $('#s-aname').value,
        countdown_enabled: $('#s-cdon').checked, countdown_label: $('#s-cdlabel').value,
        countdown_target: $('#s-cddate').value ? new Date($('#s-cddate').value).toISOString() : '',
        countdown_done_text: $('#s-cddone').value, countdown_link_url: $('#s-cdurl').value, countdown_link_label: $('#s-cdbtn').value,
        main_menu_label: $('#s-menu').value, gallery_label: $('#s-gallabel').value,
        shop_label: $('#s-shoplabel').value, shop_button: $('#s-shopbtn').value, shop_url: $('#s-shopurl').value, shop_carousel_enabled: $('#s-shopcar').checked, shop_feed_url: $('#s-shopfeed').value,
        crowdfunding_enabled: $('#s-cfon').checked, crowdfunding_message: $('#s-cfmsg').value, crowdfunding_url: $('#s-cfurl').value,
        support_external_url: $('#s-exturl').value, support_external_label: $('#s-extlabel').value,
        type_labels: { video: $('#s-lv').value, dispatch: $('#s-ld').value, article: $('#s-la').value },
        footer_text: $('#s-foot').value,
      };
      try { await api('/admin/api/settings', { method: 'PUT', body }); dirty = false; toast('Settings saved'); } catch (err) { $('#form-error').textContent = err.message; }
    });
    $('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/admin/api/password', { method: 'POST', body: { current: $('#pw-cur').value, next: $('#pw-new').value } });
        $('#pw-cur').value = ''; $('#pw-new').value = ''; toast('Password changed');
      } catch (err) { toast(err.message, true); }
    });
    $('#del-demo')?.addEventListener('click', async () => {
      if (!confirm('Delete every demo post?')) return;
      const r = await api('/admin/api/demo-posts', { method: 'DELETE' });
      toast(`${r.deleted} demo posts deleted`); settingsView();
    });
  }

  /* ---------------- Start ---------------- */
  api('/admin/session').then((s) => (s.authed ? showApp() : showLogin())).catch(showLogin);
})();
