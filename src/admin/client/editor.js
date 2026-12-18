import { isHiddenSubject } from '@/site.config';
import { h, href, toast, openModal, confirmDialog, debounce, modKey, isMac } from './ui.js';
import { createEditor } from './cm.js';
import { createMeta } from './meta.js';
import { getRenderer, mountHtml } from './preview.js';
import * as dlg from './dialogs.js';
import { CALLOUT_TYPES } from '../shared/snippets.mjs';
import { parsePost, updatePost, createPostText, validateData, today } from '../shared/frontmatter.mjs';
import { isValidSlug } from '../shared/slug.mjs';
import { parseFenceInfo, fenceText, emptyFence } from '../shared/fence.mjs';

const COLORS = { note: '#3b82f6', tip: '#10b981', important: '#8b5cf6', warning: '#f59e0b', caution: '#ef4444', example: '#64748b', observation: '#0891b2', complexity: '#ea580c', details: '#94a3b8' };
const SHORTCUTS = [['Mod+S', 'Save'], ['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+U', 'Underline'], ['Mod+Shift+X', 'Strikethrough'], ['Mod+E', 'Inline code'], ['Mod+K', 'Insert link'], ['Mod+Alt+C', 'Code block (edit when inside one)'], ['Mod+Alt+M', 'Equation'],
  ['Mod+Alt+1…4', 'Heading 1–4'], ['Mod+Alt+0', 'Normal paragraph'], ['Mod+Shift+8', 'Bulleted list'], ['Mod+Shift+7', 'Numbered list'], ['Mod+Shift+9', 'Quote'], ['Mod+\\', 'Cycle Write / Split / Preview'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']];

export async function mount({ app, backend }) {
  const slugParam = new URLSearchParams(location.search).get('slug');
  let isNew = !slugParam, sha = null, parsed = null, leading = '\n', saving = false;
  const posts = await backend.list();
  const categories = posts.map((p) => p.category).filter(Boolean);
  if (!isNew) {
    let res;
    try { res = await backend.get(slugParam); } catch (e) { app.replaceChildren(h('div', { class: 'adm-page' }, h('div', { class: 'adm-error-box' }, `Could not open “${slugParam}”: ${e.message} `, h('a', { href: href('/admin/posts/') }, 'Back to posts')))); return; }
    parsed = parsePost(res.raw); sha = res.sha;
    if (parsed.errors.length) { app.replaceChildren(h('div', { class: 'adm-page' }, h('div', { class: 'adm-error-box' }, `The frontmatter of “${slugParam}” cannot be read (${parsed.errors[0]}). Fix the file by hand first.`))); return; }
    leading = parsed.body.match(/^\s*/)[0];
  }
  const d0 = parsed?.data ?? {};
  const initial = { slug: slugParam ?? '', description: d0.description ?? '', date: d0.date ?? today(), updated: d0.updated ?? '', order: d0.order ?? '', category: d0.category ?? '', tags: d0.tags ?? [], draft: isNew ? true : d0.draft === true, featured: d0.featured === true };
  const initialTitle = d0.title ?? '', initialBody = parsed ? parsed.body.slice(leading.length) : '';

  // ---------- layout
  const titleEl = h('input', { class: 'ed-title', value: initialTitle, placeholder: 'Post title', 'aria-label': 'Title', onInput: () => changed() });
  const statusEl = h('span', { class: 'ed-status', dataset: { state: 'clean' }, role: 'status' }, isNew ? 'New post' : 'Saved');
  const stateEl = h('span', { class: 'ed-state' });
  const saveBtn = h('button', { class: 'adm-btn', type: 'button', 'data-action': 'save', onClick: () => save() }, 'Save');
  const publishBtn = h('button', { class: 'adm-btn primary', type: 'button', 'data-action': 'publish', onClick: () => save({ publish: metaCtl.values().draft }) }, 'Publish');
  const moreBtn = h('button', { class: 'adm-btn ghost ed-more', type: 'button', 'aria-label': 'More actions', title: 'More actions', onClick: () => openMenu(moreBtn, [
    ['Open on site ↗', () => window.open(href(`/posts/${metaCtl.values().slug}/`), '_blank'), !isNew && !metaCtl.values().draft && !isHiddenSubject(metaCtl.values().category)],
    ['Unpublish (move to drafts)', () => save({ publish: false }), !isNew && !metaCtl.values().draft],
    ['Keyboard shortcuts', () => dlg.shortcutsDialog(SHORTCUTS)], ['Delete post…', del, !isNew]], { alignRight: true }) }, '⋯');
  const metaBtn = h('button', { class: 'adm-btn ghost ed-settings-btn', type: 'button', 'aria-pressed': 'false', 'aria-controls': 'ed-side', title: 'Slug, subject, tags, date, status', onClick: () => setMetaOpen(metaEl.hidden) }, 'Post settings');
  const metaCtl = createMeta({ isNew, initial, categories, titleEl, onChange: () => changed(), onClose: () => setMetaOpen(false) });
  const metaEl = metaCtl.el; metaEl.id = 'ed-side';
  function setMetaOpen(open) { metaEl.hidden = !open; metaBtn.setAttribute('aria-pressed', String(open)); }
  setMetaOpen(isNew);

  const write = h('div', { class: 'ed-write' }), proseEl = h('div', { class: 'prose' }), errBox = h('div', { class: 'adm-error-box pv-error', hidden: true });
  const pvCrumbs = h('div', { class: 'pv-crumbs' }), pvTitle = h('h1', { class: 'pv-title' }), pvLede = h('p', { class: 'pv-lede' }), pvMeta = h('div', { class: 'pv-meta' });
  const preview = h('div', { class: 'ed-preview' }, h('article', { class: 'pv-article' }, errBox, pvCrumbs, pvTitle, pvLede, pvMeta, proseEl));
  const split = h('div', { class: 'ed-split', dataset: { view: 'split' } }, write, preview);
  const footL = h('span', {}), footPos = h('span', { class: 'sp' }, '');
  const toolbar = h('div', { class: 'ed-toolbar', role: 'toolbar', 'aria-label': 'Formatting' });

  app.replaceChildren(h('div', { class: 'ed' },
    h('div', { class: 'ed-top' },
      h('a', { class: 'ed-back', href: href('/admin/posts/'), title: 'All posts', 'aria-label': 'All posts' }, '←'),
      h('div', { class: 'ed-heading' }, titleEl, h('div', { class: 'ed-sub' }, stateEl, statusEl)),
      h('div', { class: 'ed-actions' }, metaBtn, saveBtn, publishBtn, moreBtn)),
    h('div', { class: 'ed-body' }, h('div', { class: 'ed-main' }, toolbar, split), metaEl),
    h('div', { class: 'ed-foot' }, footL, footPos, h('span', {}, `${modKey}+S to save`))));

  // ---------- editor
  const keys = [
    ['Mod-s', () => save()], ['Mod-b', () => cm.wrap('**', '**', 'bold text')], ['Mod-i', () => cm.wrap('*', '*', 'italic text')], ['Mod-u', () => cm.wrap('<u>', '</u>', 'underlined')], ['Mod-Shift-x', () => cm.wrap('~~', '~~', 'struck text')],
    ['Mod-e', () => cm.wrap('`', '`', 'code')], ['Mod-k', () => insertLink()], ['Mod-Alt-c', () => openCode()], ['Mod-Alt-m', () => insertMath()],
    ['Mod-Alt-0', () => cm.setHeading(0)], ['Mod-Alt-1', () => cm.setHeading(1)], ['Mod-Alt-2', () => cm.setHeading(2)], ['Mod-Alt-3', () => cm.setHeading(3)], ['Mod-Alt-4', () => cm.setHeading(4)],
    ['Mod-Shift-8', () => cm.toggleLines('ul')], ['Mod-Shift-7', () => cm.toggleLines('ol')], ['Mod-Shift-9', () => cm.toggleLines('quote')], ['Mod-\\', () => cycleView()],
  ].map(([key, run]) => ({ key, preventDefault: true, run: () => { run(); return true; } }));
  const cm = createEditor(write, { doc: initialBody, keys, onChange: () => changed(), onSelection: () => { updateFooter(); codeBtn.setAttribute('aria-pressed', String(!!cm.cursorFence())); },
    onPasteFiles: (files) => files.forEach(uploadAndInsert) });

  async function uploadAndInsert(file) {
    try { toast('Uploading image…'); const r = await backend.uploadImage(file); cm.insertInline(`![${file.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')}](${r.url})`); } catch (e) { toast(e.message, 'error'); }
  }
  const insertLink = async () => { const r = await dlg.linkDialog(cm.sel().text); if (r) cm.insertInline(r); else cm.focus(); };
  const insertMath = async () => { const r = await dlg.mathDialog(cm.sel().text); if (!r) return cm.focus(); r.startsWith('$$\n') ? cm.insertBlock(r) : cm.insertInline(r); };
  async function openCode() {
    const f = cm.cursorFence(), s = cm.sel();
    const initial = f ? { model: parseFenceInfo(f.info), code: f.code, editing: true } : { model: { ...emptyFence(), lang: localStorage.getItem('admin:lang') || 'cpp' }, code: s.text };
    const r = await dlg.codeDialog({ initial });
    if (!r) return cm.focus();
    localStorage.setItem('admin:lang', r.model.lang);
    const text = fenceText(r.model, r.code);
    if (f) cm.replace(f.from, f.to, text, f.from + text.length); else { if (s.from !== s.to) cm.replace(s.from, s.to, ''); cm.insertBlock(text); }
  }
  function cycleView() { const v = split.dataset.view; split.dataset.view = v === 'split' ? 'preview' : v === 'preview' ? 'editor' : 'split'; syncViewBtns(); }

  // ---------- toolbar
  let openMenuEl = null;
  function openMenu(anchor, items, { alignRight = false } = {}) {
    openMenuEl?.remove();
    const m = h('div', { class: 'tb-menu', role: 'menu' }, items.filter((i) => i[2] !== false).map(([label, run, , extra]) => h('button', { type: 'button', role: 'menuitem', onClick: () => { m.remove(); openMenuEl = null; run(); } }, extra?.color && h('span', { class: 'tb-dot', style: { '--c': extra.color } }), label, extra?.kbd && h('kbd', {}, extra.kbd.replace('Mod', modKey)))));
    const r = anchor.getBoundingClientRect(); Object.assign(m.style, { position: 'fixed', top: r.bottom + 4 + 'px' });
    document.body.append(m); openMenuEl = m;
    m.style.left = Math.max(8, Math.min(alignRight ? r.right - m.offsetWidth : r.left, window.innerWidth - m.offsetWidth - 8)) + 'px';
    const away = (e) => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); openMenuEl = null; document.removeEventListener('mousedown', away, true); } };
    document.addEventListener('mousedown', away, true);
  }
  const ICONS = {
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    ul: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    ol: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5h1v4M4 9h2M4 15h2l-2 3h2"/>',
    quote: '<path d="M5 5v14"/><path d="M10 8h9M10 12h9M10 16h6"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
    task: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  };
  const icon = (name) => { const s = h('span', { class: 'tb-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`; return s; };
  const tb = (label, title, run, cls = '') => h('button', { class: `tb-btn ${cls}`, type: 'button', title, 'aria-label': title, onMousedown: (e) => e.preventDefault(), onClick: run }, label);
  const group = (label, ...kids) => h('div', { class: 'tb-group', role: 'group', 'aria-label': label }, kids);
  const headingBtn = tb('Paragraph ▾', 'Text style: paragraph or heading', () => openMenu(headingBtn, [['Paragraph', () => cm.setHeading(0), true, { kbd: 'Mod+Alt+0' }], ...[1, 2, 3, 4].map((n) => [`Heading ${n}`, () => cm.setHeading(n), true, { kbd: `Mod+Alt+${n}` }])]), 'tb-text');
  const calloutBtn = tb('Callout ▾', 'Insert a tip, note, warning, example…', () => openMenu(calloutBtn, CALLOUT_TYPES.map(([t, l]) => [l, async () => { const r = await dlg.calloutDialog(t, cm.sel().text); if (r) cm.insertBlock(r); else cm.focus(); }, true, { color: COLORS[t] }])), 'tb-text');
  const codeBtn = tb('Code block', `Code block (${modKey}+Alt+C). Click inside an existing one to edit it.`, openCode, 'tb-text');
  const moreToolsBtn = tb('More ▾', 'More formatting: highlight, footnote, divider…', () => openMenu(moreToolsBtn, [
    ['Highlighted text', () => cm.wrap('<mark>', '</mark>', 'highlighted')], ['Keyboard key', () => cm.wrap('<kbd>', '</kbd>', 'Ctrl')],
    ['Superscript', () => cm.wrap('<sup>', '</sup>', '2')], ['Subscript', () => cm.wrap('<sub>', '</sub>', 'i')],
    ['Footnote', () => cm.insertFootnote()], ['Divider line', () => cm.insertBlock('---')]]), 'tb-text');
  const viewBtns = ['editor', 'split', 'preview'].map((v) => tb({ editor: 'Write', split: 'Split', preview: 'Preview' }[v], `${{ editor: 'Write', split: 'Split', preview: 'Preview' }[v]} view (${modKey}+\\ cycles)`, () => { split.dataset.view = v; syncViewBtns(); }, 'tb-seg'));
  const syncViewBtns = () => viewBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['editor', 'split', 'preview'][i] === split.dataset.view)));
  toolbar.append(
    group('History', tb(icon('undo'), `Undo (${modKey}+Z)`, () => cm.undo()), tb(icon('redo'), `Redo (${isMac ? '⌘+Shift+Z' : 'Ctrl+Y'})`, () => cm.redo())),
    group('Text style', headingBtn),
    group('Inline formatting',
      tb(h('b', {}, 'B'), `Bold (${modKey}+B)`, () => cm.wrap('**', '**', 'bold text')), tb(h('i', {}, 'I'), `Italic (${modKey}+I)`, () => cm.wrap('*', '*', 'italic text')),
      tb(h('u', {}, 'U'), `Underline (${modKey}+U)`, () => cm.wrap('<u>', '</u>', 'underlined')), tb(h('s', {}, 'S'), `Strikethrough (${modKey}+Shift+X)`, () => cm.wrap('~~', '~~', 'struck text')), tb(icon('code'), `Inline code (${modKey}+E)`, () => cm.wrap('`', '`', 'code')), tb(icon('link'), `Link (${modKey}+K)`, insertLink)),
    group('Blocks', tb(icon('ul'), 'Bulleted list', () => cm.toggleLines('ul')), tb(icon('ol'), 'Numbered list', () => cm.toggleLines('ol')), tb(icon('task'), 'Task list (checkboxes)', () => cm.toggleLines('task')), tb(icon('quote'), 'Blockquote', () => cm.toggleLines('quote'))),
    group('Insert',
      tb('Image', 'Insert or upload an image (you can also paste or drop one)', async () => { const r = await dlg.imageDialog(backend); if (r) cm.insertInline(r); else cm.focus(); }, 'tb-text'),
      codeBtn, tb('Equation', `LaTeX equation (${modKey}+Alt+M)`, insertMath, 'tb-text'),
      tb('Table', 'Table', async () => { const r = await dlg.tableDialog(); if (r) cm.insertBlock(r); else cm.focus(); }, 'tb-text'), calloutBtn, moreToolsBtn),
    h('span', { class: 'tb-spacer' }),
    h('div', { class: 'tb-views', role: 'group', 'aria-label': 'View' }, ...viewBtns),
    tb('?', 'Keyboard shortcuts', () => dlg.shortcutsDialog(SHORTCUTS), 'tb-help'));
  syncViewBtns();

  // ---------- preview
  const readMinutes = (md) => Math.max(1, Math.round(md.split(/\s+/).filter(Boolean).length / 200));
  function updateHeader() {
    const v = metaCtl.values();
    pvCrumbs.replaceChildren(h('span', { class: 's' }, v.category || 'Subject'));
    pvTitle.textContent = titleEl.value || 'Untitled'; pvLede.textContent = v.description;
    pvMeta.textContent = [v.date, `${readMinutes(cm.getValue())} min read`, v.draft ? 'DRAFT' : null].filter(Boolean).join(' · ');
  }
  let seq = 0;
  const renderPreview = debounce(async () => {
    const mine = ++seq;
    try { const html = await (await getRenderer())(cm.getValue()); if (mine !== seq) return; mountHtml(proseEl, html); errBox.hidden = true; }
    catch (e) { errBox.hidden = false; errBox.textContent = `Preview error: ${e.message ?? e}`; }
  }, 280);
  write.addEventListener('scroll', () => { /* editor scroller is inside .ed-write */ }, { passive: true });
  cm.view.scrollDOM.addEventListener('scroll', () => { if (split.dataset.view === 'split') preview.scrollTop = cm.scrollFraction() * (preview.scrollHeight - preview.clientHeight); }, { passive: true });
  function updateFooter() {
    const text = cm.getValue(), words = text.split(/\s+/).filter(Boolean).length, { head } = cm.view.state.selection.main, line = cm.view.state.doc.lineAt(head);
    footL.textContent = `${words} words · ${text.length} characters`; footPos.textContent = `Ln ${line.number}, Col ${head - line.from + 1}`;
  }

  // ---------- state, dirty tracking, local draft recovery
  const snapshot = () => JSON.stringify({ t: titleEl.value, m: metaCtl.values(), b: cm.getValue() });
  let saved = snapshot();
  let draftKey = `admin:draft:${slugParam ?? 'new'}`;
  const isDirty = () => snapshot() !== saved;
  const stash = debounce(() => { if (isDirty()) localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), t: titleEl.value, m: metaCtl.values(), b: cm.getValue() })); }, 1200);
  function setStatus(text, state) { statusEl.textContent = text; statusEl.dataset.state = state; }
  function refreshButtons() {
    const draft = metaCtl.values().draft, dirty = isDirty();
    // Drafts: "Save draft" + "Publish" (primary). Published posts: "Update" is the main action; unpublishing lives in the ⋯ menu and the status field.
    saveBtn.textContent = draft ? 'Save draft' : 'Update'; saveBtn.className = `adm-btn ${draft ? '' : 'primary'}`; saveBtn.disabled = saving || (!dirty && !isNew);
    publishBtn.hidden = !draft; publishBtn.disabled = saving || (isNew && !titleEl.value.trim());
    stateEl.textContent = isNew ? 'New draft' : draft ? 'Draft' : 'Published'; stateEl.dataset.state = draft ? 'draft' : 'published';
    if (!saving) setStatus(dirty ? 'Unsaved changes' : isNew ? 'New post' : 'All changes saved', dirty ? 'dirty' : 'clean');
  }
  function changed() { refreshButtons(); updateHeader(); renderPreview(); stash(); updateFooter(); }
  window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });

  const recovered = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
  if (recovered && JSON.stringify({ t: recovered.t, m: recovered.m, b: recovered.b }) !== saved) {
    const when = new Date(recovered.at).toLocaleString();
    const ok = await openModal({ title: 'Restore unsaved changes?', submitLabel: 'Restore', cancelLabel: 'Discard', content: h('p', { style: { margin: 0 } }, `This browser has unsaved edits to this post from ${when}.`) });
    if (ok) { titleEl.value = recovered.t; metaCtl.set(recovered.m); cm.setValue(recovered.b); } else localStorage.removeItem(draftKey);
  }

  // ---------- save / publish / delete
  function compose({ publish } = {}) {
    const v = metaCtl.values(), orig = parsed?.data ?? {};
    if (publish !== undefined) { v.draft = !publish; metaCtl.setDraft(v.draft); }
    const data = { ...orig, title: titleEl.value.trim(), description: v.description, date: v.date, category: v.category, tags: v.tags };
    if (v.updated) data.updated = v.updated; else delete data.updated;
    if (v.order !== '' && v.order !== undefined) data.order = Number(v.order); else delete data.order;
    if (v.draft) data.draft = true; else delete data.draft;
    if (v.featured) data.featured = true; else if ('featured' in orig) data.featured = false; else delete data.featured;
    return { v, data, body: cm.getValue() };
  }
  async function save(opts = {}) {
    if (saving) return false;
    const wasDraft = metaCtl.values().draft;
    const restoreStatus = () => { if (opts.publish !== undefined) { metaCtl.setDraft(wasDraft); refreshButtons(); updateHeader(); } };   // nothing was saved, so undo the status change
    const { v, data, body } = compose(opts);
    const errors = validateData(data);
    if (isNew && !isValidSlug(v.slug)) errors.push('Slug: use lowercase letters, numbers and single hyphens.');
    if (isNew && posts.some((p) => p.slug === v.slug)) errors.push(`A post with the slug “${v.slug}” already exists.`);
    if (errors.length) { setMetaOpen(true); toast(errors[0], 'error'); restoreStatus(); return false; }
    const raw = isNew ? createPostText(data, body) : updatePost(parsed, data, leading + body);
    const sent = snapshot();   // anything typed while the request is running stays marked as unsaved
    saving = true; setStatus('Saving…', 'clean'); refreshButtons();
    try {
      const res = await backend.save({ slug: v.slug, raw, sha, create: isNew, message: `${isNew ? 'post' : 'edit'}: ${data.title}` });
      sha = res.sha; parsed = parsePost(raw); leading = parsed.body.match(/^\s*/)[0];
      if (isNew) { isNew = false; posts.push({ slug: v.slug }); metaCtl.lockSlug(v.slug); localStorage.removeItem(draftKey); draftKey = `admin:draft:${v.slug}`; history.replaceState(null, '', href(`/admin/posts/edit/?slug=${v.slug}`)); }
      saved = sent; if (isDirty()) stash(); else localStorage.removeItem(draftKey);
      toast(backend.mode === 'dev' ? `Saved src/content/posts/${v.slug}.md` : data.draft ? 'Draft committed to GitHub.' : 'Committed to GitHub. The deploy workflow will publish it shortly.');
      return true;
    } catch (e) {
      restoreStatus();
      if (e.status === 409 && !isNew && e.sha) {
        const overwrite = await openModal({ title: 'The post changed elsewhere', submitLabel: 'Overwrite with my version', danger: true, cancelLabel: 'Keep editing',
          content: h('p', { style: { margin: 0 } }, 'The file was modified after you opened it (for example by editing it in your code editor or from another browser). Overwriting replaces that newer version with what is on screen.') });
        if (overwrite) { sha = e.sha; saving = false; return await save(opts); }
      } else toast(e.message, 'error');
      setStatus('Save failed', 'error'); return false;
    } finally { saving = false; refreshButtons(); }
  }
  async function del() {
    if (!(await confirmDialog({ title: 'Delete this post?', message: backend.mode === 'dev' ? 'The file is moved to .trash/ so you can still recover it.' : 'The file is removed with a commit; it stays in git history.', confirmLabel: 'Delete', danger: true }))) return;
    try { await backend.remove(metaCtl.values().slug, sha); saved = snapshot(); localStorage.removeItem(draftKey); toast('Post deleted.'); location.href = href('/admin/posts/'); } catch (e) { toast(e.message, 'error'); }
  }

  updateHeader(); updateFooter(); refreshButtons(); renderPreview();
  getRenderer();   // warm up syntax highlighting in the background
  if (isNew) titleEl.focus(); else cm.focus();
  window.__adminEditor = { cm, metaCtl, titleEl, save, get dirty() { return isDirty(); } };   // handy for debugging and tests
}
