// Rich "magazine" editor for long-form articles and site pages.
// Bundled with esbuild into admin/js/editor.bundle.js and exposed as window.OldWorldEditor.
import { Editor, Node, Extension, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Youtube from '@tiptap/extension-youtube';
import Placeholder from '@tiptap/extension-placeholder';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import { NodeSelection } from '@tiptap/pm/state';

/* ---------- Custom nodes ---------- */
const Figure = Node.create({
  name: 'figure',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { src: { default: '' }, alt: { default: '' }, caption: { default: '' }, layout: { default: 'full' } };
  },
  parseHTML() {
    return [
      {
        tag: 'figure',
        getAttrs: (dom) => {
          const img = dom.querySelector('img');
          if (!img) return false;
          const m = (dom.className || '').match(/fig-(full|wide|left|right|small)/);
          return {
            src: img.getAttribute('src'), alt: img.getAttribute('alt') || '',
            caption: dom.querySelector('figcaption')?.textContent || '',
            layout: dom.dataset.layout || (m && m[1]) || 'full',
          };
        },
      },
      { tag: 'img[src]', getAttrs: (dom) => ({ src: dom.getAttribute('src'), alt: dom.getAttribute('alt') || '' }) },
    ];
  },
  renderHTML({ node }) {
    const { src, alt, caption, layout } = node.attrs;
    const out = ['figure', { class: `fig fig-${layout}`, 'data-type': 'figure', 'data-layout': layout }, ['img', { src, alt, loading: 'lazy' }]];
    if (caption) out.push(['figcaption', {}, caption]);
    return out;
  },
});

const PullQuote = Node.create({
  name: 'pullQuote',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  addAttributes() {
    return {
      align: {
        default: 'center',
        parseHTML: (el) => ((el.className || '').match(/pq-(left|right|wide|center)/) || [])[1] || 'center',
        renderHTML: () => ({}),
      },
    };
  },
  parseHTML() { return [{ tag: 'blockquote.pullquote', priority: 60 }]; },
  renderHTML({ node }) {
    return ['blockquote', { class: `pullquote pq-${node.attrs.align}`, 'data-type': 'pull-quote' }, 0];
  },
});

const FlowColumns = Node.create({
  name: 'flowColumns',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { count: { default: 2, parseHTML: (el) => Number(el.dataset.count) || 2, renderHTML: () => ({}) } };
  },
  parseHTML() { return [{ tag: 'div.flow-cols' }]; },
  renderHTML({ node }) {
    return ['div', { class: 'flow-cols', 'data-type': 'flow-columns', 'data-count': node.attrs.count }, 0];
  },
});

const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML() { return [{ tag: 'div.layout-col' }]; },
  renderHTML() { return ['div', { class: 'layout-col', 'data-type': 'column' }, 0]; },
});

const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,3}',
  defining: true,
  addAttributes() {
    return { count: { default: 2, parseHTML: (el) => Number(el.dataset.count) || 2, renderHTML: () => ({}) } };
  },
  parseHTML() { return [{ tag: 'div.layout-cols' }]; },
  renderHTML({ node }) {
    return ['div', { class: 'layout-cols', 'data-type': 'columns', 'data-count': node.childCount }, 0];
  },
});

const Sidebar = Node.create({
  name: 'sidebar',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { float: { default: 'none', parseHTML: (el) => (el.classList.contains('side-right') ? 'right' : 'none'), renderHTML: () => ({}) } };
  },
  parseHTML() { return [{ tag: 'aside.sidebar' }]; },
  renderHTML({ node }) {
    return ['aside', { class: `sidebar${node.attrs.float === 'right' ? ' side-right' : ''}`, 'data-type': 'sidebar' }, 0];
  },
});

// Paragraph styles: lede (large intro) and drop cap.
const ParagraphStyle = Extension.create({
  name: 'paragraphStyle',
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        pstyle: {
          default: null,
          parseHTML: (el) => {
            const c = ['lede', 'dropcap'].filter((x) => el.classList.contains(x));
            return c.length ? c.join(' ') : null;
          },
          renderHTML: (a) => (a.pstyle ? { class: a.pstyle } : {}),
        },
      },
    }];
  },
});

/* ---------- Helpers ---------- */
const CONTAINERS = ['pullQuote', 'flowColumns', 'columns', 'sidebar'];

function findAncestor(state, names) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (names.includes(node.type.name)) return { node, pos: $from.before(d), depth: d };
  }
  return null;
}

function unwrap(editor) {
  const found = findAncestor(editor.state, CONTAINERS);
  if (!found) return false;
  const { node, pos } = found;
  let content = node.content;
  if (node.type.name === 'columns') {
    const parts = [];
    node.forEach((col) => col.forEach((child) => parts.push(child)));
    content = parts;
  }
  editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, content));
  editor.commands.focus();
  return true;
}

function setAncestorAttrs(editor, name, attrs) {
  const found = findAncestor(editor.state, [name]);
  if (!found) return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, ...attrs }));
  editor.commands.focus();
}

const p = (text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });

function wrapOrInsert(editor, type, attrs, template) {
  const { empty } = editor.state.selection;
  if (!empty && editor.can().wrapIn(type, attrs)) return editor.chain().focus().wrapIn(type, attrs).run();
  return editor.chain().focus().insertContent({ type, attrs, content: template }).run();
}

function setColumnCount(editor, n) {
  const found = findAncestor(editor.state, ['columns']);
  if (!found) return;
  const { node, pos } = found;
  const schema = editor.schema;
  const cols = [];
  node.forEach((c) => cols.push(c));
  if (n > cols.length) while (cols.length < n) cols.push(schema.nodes.column.create(null, schema.nodes.paragraph.create()));
  else if (n < cols.length) {
    const extra = cols.splice(n);
    const merged = [];
    cols[n - 1].forEach((c) => merged.push(c));
    extra.forEach((col) => col.forEach((c) => merged.push(c)));
    cols[n - 1] = schema.nodes.column.create(null, merged);
  }
  editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.columns.create({ count: n }, cols)));
  editor.commands.focus();
}

/* ---------- Toolbar ---------- */
const I = {
  bold: '<b>B</b>', italic: '<i>I</i>', underline: '<u>U</u>', strike: '<s>S</s>',
  undo: '&#8630;', redo: '&#8631;',
  left: '<svg viewBox="0 0 20 20"><path d="M3 4h14v2H3zm0 4h9v2H3zm0 4h14v2H3zm0 4h9v2H3z"/></svg>',
  center: '<svg viewBox="0 0 20 20"><path d="M3 4h14v2H3zm3 4h8v2H6zm-3 4h14v2H3zm3 4h8v2H6z"/></svg>',
  right: '<svg viewBox="0 0 20 20"><path d="M3 4h14v2H3zm5 4h9v2H8zm-5 4h14v2H3zm5 4h9v2H8z"/></svg>',
  justify: '<svg viewBox="0 0 20 20"><path d="M3 4h14v2H3zm0 4h14v2H3zm0 4h14v2H3zm0 4h14v2H3z"/></svg>',
  ul: '<svg viewBox="0 0 20 20"><path d="M3 4h2v2H3zm4 0h10v2H7zM3 9h2v2H3zm4 0h10v2H7zm-4 5h2v2H3zm4 0h10v2H7z"/></svg>',
  ol: '<svg viewBox="0 0 20 20"><path d="M2 3h2v4H3V4H2zm5 1h10v2H7zm0 5h10v2H7zm0 5h10v2H7zM2 9h3v1l-2 2h2v1H2v-1l2-2H2zm0 5h3v4H2v-1h2v-.5H3v-1h1V15H2z"/></svg>',
};

function btn(label, title, onClick, isActive) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tb-btn'; b.innerHTML = label; b.title = title; b.setAttribute('aria-label', title);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', onClick);
  b._active = isActive;
  return b;
}
function group(...children) {
  const g = document.createElement('div'); g.className = 'tb-group'; g.append(...children); return g;
}
function select(title, options, onChange) {
  const s = document.createElement('select'); s.className = 'tb-select'; s.title = title; s.setAttribute('aria-label', title);
  for (const [value, label] of options) { const o = document.createElement('option'); o.value = value; o.textContent = label; s.append(o); }
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

function create(mount, opts = {}) {
  const upload = opts.upload || (async () => []);
  mount.classList.add('pe');
  const toolbar = document.createElement('div'); toolbar.className = 'pe-toolbar';
  const context = document.createElement('div'); context.className = 'pe-context';
  const surface = document.createElement('div'); surface.className = 'pe-surface';
  const status = document.createElement('div'); status.className = 'pe-status';
  mount.append(toolbar, context, surface, status);

  const fileInput = document.createElement('input');
  fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.multiple = true; fileInput.hidden = true;
  mount.append(fileInput);

  async function insertImages(files, pos) {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    status.textContent = `Uploading ${imgs.length} image${imgs.length > 1 ? 's' : ''}…`;
    try {
      const uploaded = await upload(imgs);
      const nodes = uploaded.map((u) => ({ type: 'figure', attrs: { src: u.src, alt: '', layout: 'full' } }));
      const chain = editor.chain().focus();
      (pos != null ? chain.insertContentAt(pos, nodes) : chain.insertContent(nodes)).run();
    } catch (e) { alert(e.message || 'Upload failed'); }
    updateStatus();
  }

  const editor = new Editor({
    element: surface,
    content: opts.html || '',
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        codeBlock: false,
        code: false,
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: null } },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight,
      TextStyle, Color,
      Youtube.configure({ nocookie: true, modestBranding: true, width: 640, height: 360 }),
      Placeholder.configure({ placeholder: opts.placeholder || 'Begin writing…' }),
      ParagraphStyle, Figure, PullQuote, FlowColumns, Column, Columns, Sidebar,
    ],
    editorProps: {
      attributes: { class: 'rich pe-content', spellcheck: 'true' },
      handleDrop(view, event, slice, moved) {
        if (moved || !event.dataTransfer?.files?.length) return false;
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        insertImages(event.dataTransfer.files, coords?.pos);
        return true;
      },
      handlePaste(view, event) {
        const files = event.clipboardData?.files;
        if (!files?.length) return false;
        insertImages(files);
        return true;
      },
    },
    onUpdate: () => { updateStatus(); opts.onChange && opts.onChange(); },
    onSelectionUpdate: () => refresh(),
    onTransaction: () => refresh(),
  });

  const c = () => editor.chain().focus();
  const styleSel = select('Text style', [
    ['p', 'Paragraph'], ['lede', 'Lead paragraph'], ['dropcap', 'Drop-cap paragraph'],
    ['h2', 'Heading'], ['h3', 'Subheading'], ['h4', 'Small caps heading'],
  ], (v) => {
    if (v.startsWith('h')) c().setHeading({ level: Number(v[1]) }).run();
    else {
      c().setParagraph().run();
      editor.chain().focus().updateAttributes('paragraph', { pstyle: v === 'p' ? null : v }).run();
    }
  });

  const insertSel = select('Insert', [
    ['', 'Insert…'], ['image', 'Image (upload)'], ['imageurl', 'Image from URL'], ['pq', 'Pull quote'],
    ['quote', 'Block quote'], ['flow2', 'Text in 2 columns (flowing)'], ['flow3', 'Text in 3 columns (flowing)'],
    ['cols2', 'Side-by-side: 2 columns'], ['cols3', 'Side-by-side: 3 columns'], ['sidebar', 'Sidebar box'],
    ['hr', 'Ornamental divider'], ['youtube', 'YouTube video'],
  ], (v) => {
    insertSel.value = '';
    if (v === 'image') fileInput.click();
    if (v === 'imageurl') {
      const src = prompt('Image URL');
      if (src) c().insertContent({ type: 'figure', attrs: { src, layout: 'full' } }).run();
    }
    if (v === 'pq') wrapOrInsert(editor, 'pullQuote', { align: 'center' }, [p('Pull quote text'), p('— Attribution (optional)')]);
    if (v === 'quote') c().toggleBlockquote().run();
    if (v === 'flow2' || v === 'flow3') wrapOrInsert(editor, 'flowColumns', { count: Number(v.slice(-1)) }, [p('Flowing column text…')]);
    if (v === 'cols2' || v === 'cols3') {
      const n = Number(v.slice(-1));
      c().insertContent({ type: 'columns', attrs: { count: n }, content: Array.from({ length: n }, (_, i) => ({ type: 'column', content: [p(`Column ${i + 1}`)] })) }).run();
    }
    if (v === 'sidebar') wrapOrInsert(editor, 'sidebar', { float: 'none' }, [{ type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Sidebar' }] }, p('Sidebar text…')]);
    if (v === 'hr') c().setHorizontalRule().run();
    if (v === 'youtube') {
      const src = prompt('YouTube link');
      if (src) c().setYoutubeVideo({ src }).run();
    }
  });
  fileInput.addEventListener('change', () => { insertImages(fileInput.files); fileInput.value = ''; });

  const marks = [
    btn(I.bold, 'Bold (Ctrl+B)', () => c().toggleBold().run(), () => editor.isActive('bold')),
    btn(I.italic, 'Italic (Ctrl+I)', () => c().toggleItalic().run(), () => editor.isActive('italic')),
    btn(I.underline, 'Underline (Ctrl+U)', () => c().toggleUnderline().run(), () => editor.isActive('underline')),
    btn(I.strike, 'Strikethrough', () => c().toggleStrike().run(), () => editor.isActive('strike')),
    btn('<span class="hl">H</span>', 'Highlight', () => c().toggleHighlight().run(), () => editor.isActive('highlight')),
    btn('&#128279;', 'Link', () => {
      const prev = editor.getAttributes('link').href || '';
      const href = prompt('Link URL (leave empty to remove)', prev);
      if (href === null) return;
      if (!href) c().extendMarkRange('link').unsetLink().run();
      else c().extendMarkRange('link').setLink({ href }).run();
    }, () => editor.isActive('link')),
    btn('&#10006;', 'Clear formatting', () => c().unsetAllMarks().run()),
  ];
  const aligns = ['left', 'center', 'right', 'justify'].map((a) =>
    btn(I[a], `Align ${a}`, () => c().setTextAlign(a).run(), () => editor.isActive({ textAlign: a })));
  const lists = [
    btn(I.ul, 'Bulleted list', () => c().toggleBulletList().run(), () => editor.isActive('bulletList')),
    btn(I.ol, 'Numbered list', () => c().toggleOrderedList().run(), () => editor.isActive('orderedList')),
    btn('&ldquo;', 'Block quote', () => c().toggleBlockquote().run(), () => editor.isActive('blockquote')),
  ];
  const history = [
    btn(I.undo, 'Undo (Ctrl+Z)', () => c().undo().run()),
    btn(I.redo, 'Redo (Ctrl+Shift+Z)', () => c().redo().run()),
  ];
  // Text colour: the site's own colours (they follow the Colors page), or any colour from the picker.
  const SWATCHES = [
    ['var(--rubric)', 'Rubric red'], ['var(--poppy)', 'Rose'], ['var(--sun)', 'Parchment gold'], ['var(--verdigris)', 'Verdigris'],
    ['#c39c6b', 'Gold'], ['var(--dispatch)', 'Mist blue'], ['var(--mist)', 'Slate blue'], ['var(--muted)', 'Muted'],
  ];
  const colorWrap = document.createElement('span');
  colorWrap.className = 'tb-color';
  const colorBtn = btn('<span class="tb-color-a">A</span><span class="tb-color-bar"></span>', 'Text colour', () => {
    colorPop.hidden = !colorPop.hidden;
    colorBtn.setAttribute('aria-expanded', String(!colorPop.hidden));
  });
  colorBtn.setAttribute('aria-haspopup', 'true');
  colorBtn.setAttribute('aria-expanded', 'false');
  const colorPop = document.createElement('div');
  colorPop.className = 'tb-color-pop';
  colorPop.hidden = true;
  colorPop.innerHTML = `<div class="tb-swatches">${SWATCHES.map(([c, n]) => `<button type="button" class="tb-swatch" data-color="${c}" title="${n}" aria-label="${n}" style="background:${c}"></button>`).join('')}</div>
    <div class="tb-color-row"><label class="tb-custom">Other colour <input type="color" value="#d4907f"></label><button type="button" class="tb-btn tb-color-clear">Default colour</button></div>`;
  colorPop.addEventListener('mousedown', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); }); // keep the text selected
  const closeColor = () => { colorPop.hidden = true; colorBtn.setAttribute('aria-expanded', 'false'); };
  colorPop.addEventListener('click', (e) => {
    const sw = e.target.closest('.tb-swatch');
    if (sw) { c().setColor(sw.dataset.color).run(); closeColor(); }
    if (e.target.closest('.tb-color-clear')) { c().unsetColor().run(); closeColor(); }
  });
  colorPop.querySelector('input[type=color]').addEventListener('input', (e) => { editor.chain().setColor(e.target.value).run(); });
  colorPop.querySelector('input[type=color]').addEventListener('change', () => { editor.commands.focus(); closeColor(); });
  document.addEventListener('mousedown', (e) => { if (!colorWrap.contains(e.target)) closeColor(); });
  colorWrap.append(colorBtn, colorPop);
  colorBtn._active = () => !!editor.getAttributes('textStyle').color;
  const showColor = () => { colorWrap.querySelector('.tb-color-bar').style.background = editor.getAttributes('textStyle').color || 'currentColor'; };
  editor.on('selectionUpdate', showColor);
  editor.on('transaction', showColor);

  toolbar.append(group(styleSel), group(...marks, colorWrap), group(...aligns), group(...lists), group(insertSel), group(...history));
  const allBtns = [...marks, colorBtn, ...aligns, ...lists];

  // Context toolbar for the selected figure / container.
  function refresh() {
    for (const b of allBtns) if (b._active) b.classList.toggle('on', !!b._active());
    if (editor.isActive('heading', { level: 2 })) styleSel.value = 'h2';
    else if (editor.isActive('heading', { level: 3 })) styleSel.value = 'h3';
    else if (editor.isActive('heading', { level: 4 })) styleSel.value = 'h4';
    else {
      const ps = editor.getAttributes('paragraph').pstyle;
      styleSel.value = ps && ps.includes('dropcap') ? 'dropcap' : ps === 'lede' ? 'lede' : 'p';
    }
    buildContext();
  }

  let contextKey = '';
  function buildContext() {
    const sel = editor.state.selection;
    const fig = sel instanceof NodeSelection && sel.node.type.name === 'figure' ? sel.node : null;
    const anc = findAncestor(editor.state, CONTAINERS);
    const key = fig ? `fig:${sel.from}:${JSON.stringify(fig.attrs)}` : anc ? `${anc.node.type.name}:${anc.pos}:${JSON.stringify(anc.node.attrs)}:${anc.node.childCount}` : '';
    if (key === contextKey) return;
    contextKey = key;
    context.innerHTML = '';
    context.hidden = !key;
    if (fig) {
      const pos = sel.from;
      const setAttrs = (attrs) => {
        const node = editor.state.doc.nodeAt(pos);
        if (!node || node.type.name !== 'figure') return;
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
        tr.setSelection(NodeSelection.create(tr.doc, pos)); // select the image in the updated document
        editor.view.dispatch(tr);
      };
      const label = document.createElement('span'); label.className = 'ctx-label'; label.textContent = 'Image';
      const layouts = [['full', 'Full width'], ['wide', 'Extra wide'], ['small', 'Centered small'], ['left', 'Float left'], ['right', 'Float right']]
        .map(([v, t]) => {
          const b = btn(t, `Layout: ${t}`, () => setAttrs({ layout: v }));
          b.classList.toggle('on', fig.attrs.layout === v);
          return b;
        });
      const cap = document.createElement('input');
      cap.className = 'ctx-input'; cap.placeholder = 'Caption'; cap.value = fig.attrs.caption || '';
      cap.addEventListener('change', () => setAttrs({ caption: cap.value }));
      const alt = document.createElement('input');
      alt.className = 'ctx-input'; alt.placeholder = 'Alt text (describe the image)'; alt.value = fig.attrs.alt || '';
      alt.addEventListener('change', () => setAttrs({ alt: alt.value }));
      const del = btn('Remove', 'Remove image', () => c().deleteSelection().run());
      del.classList.add('danger');
      context.append(label, group(...layouts), cap, alt, del);
      return;
    }
    if (!anc) return;
    const name = anc.node.type.name;
    const label = document.createElement('span'); label.className = 'ctx-label';
    const parts = [label];
    if (name === 'pullQuote') {
      label.textContent = 'Pull quote';
      parts.push(group(...[['center', 'Centered'], ['wide', 'Large'], ['left', 'Float left'], ['right', 'Float right']].map(([v, t]) => {
        const b = btn(t, t, () => setAncestorAttrs(editor, 'pullQuote', { align: v })); b.classList.toggle('on', anc.node.attrs.align === v); return b;
      })));
    } else if (name === 'flowColumns') {
      label.textContent = 'Flowing columns';
      parts.push(group(...[2, 3].map((n) => {
        const b = btn(`${n} columns`, `${n} columns`, () => setAncestorAttrs(editor, 'flowColumns', { count: n })); b.classList.toggle('on', anc.node.attrs.count === n); return b;
      })));
    } else if (name === 'columns') {
      label.textContent = 'Side-by-side columns';
      parts.push(group(...[2, 3].map((n) => {
        const b = btn(`${n} columns`, `${n} columns`, () => setColumnCount(editor, n)); b.classList.toggle('on', anc.node.childCount === n); return b;
      })));
    } else if (name === 'sidebar') {
      label.textContent = 'Sidebar';
      parts.push(group(...[['none', 'Full width'], ['right', 'Float right']].map(([v, t]) => {
        const b = btn(t, t, () => setAncestorAttrs(editor, 'sidebar', { float: v })); b.classList.toggle('on', anc.node.attrs.float === v); return b;
      })));
    }
    const un = btn('Remove box (keep text)', 'Unwrap', () => unwrap(editor));
    parts.push(un);
    context.append(...parts);
  }

  function updateStatus() {
    const words = editor.state.doc.textContent.trim().split(/\s+/).filter(Boolean).length;
    status.textContent = `${words.toLocaleString()} words · ~${Math.max(1, Math.round(words / 230))} min read`;
  }
  updateStatus();
  refresh();

  return {
    editor,
    getHTML: () => (editor.isEmpty ? '' : editor.getHTML()),
    setHTML: (html) => editor.commands.setContent(html || ''),
    focus: () => editor.commands.focus(),
    destroy: () => editor.destroy(),
  };
}

window.OldWorldEditor = { create };
