import { isHiddenSubject } from '@/site.config';
import { h, href, fmtDate, toast, confirmDialog } from './ui.js';
import { parsePost, updatePost } from '../shared/frontmatter.mjs';

export async function mount({ app, backend }) {
  let posts = await backend.list();
  const state = { q: '', status: 'all', category: 'all' };
  const q = h('input', { class: 'adm-input', type: 'search', placeholder: 'Search title, tag, slug…  (press /)', onInput: (e) => { state.q = e.target.value.toLowerCase(); draw(); } });
  const status = h('select', { class: 'adm-select', onChange: (e) => { state.status = e.target.value; draw(); } },
    ['all', 'published', 'draft'].map((v) => h('option', { value: v }, { all: 'All statuses', published: 'Published', draft: 'Drafts' }[v])));
  const category = h('select', { class: 'adm-select', onChange: (e) => { state.category = e.target.value; draw(); } });
  const tbody = h('tbody'), count = h('span', { class: 'adm-count' });

  async function setDraft(p, draft) {
    try {
      const cur = await backend.get(p.slug), parsed = parsePost(cur.raw), data = { ...parsed.data };
      if (draft) data.draft = true; else delete data.draft;
      const res = await backend.save({ slug: p.slug, raw: updatePost(parsed, data, parsed.body), sha: cur.sha, message: `${draft ? 'unpublish' : 'publish'}: ${p.title}` });
      Object.assign(p, { draft, sha: res.sha }); toast(draft ? 'Moved to drafts.' : 'Published.'); draw();
    } catch (e) { toast(e.message, 'error'); }
  }
  async function del(p) {
    if (!(await confirmDialog({ title: 'Delete post?', message: `“${p.title}” will be removed${backend.mode === 'dev' ? ' (moved to .trash/)' : ' with a commit (recoverable from git history)'}.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await backend.remove(p.slug, p.sha); posts = posts.filter((x) => x !== p); toast('Post deleted.'); fill(); draw(); } catch (e) { toast(e.message, 'error'); }
  }
  function fill() {
    const cats = [...new Set(posts.map((p) => p.category).filter(Boolean))].sort();
    category.replaceChildren(h('option', { value: 'all' }, 'All subjects'), ...cats.map((c) => h('option', { value: c }, c)));
    category.value = cats.includes(state.category) ? state.category : 'all';
  }
  function draw() {
    const shown = posts.filter((p) =>
      (state.status === 'all' || (state.status === 'draft') === p.draft) && (state.category === 'all' || p.category === state.category) &&
      (!state.q || [p.title, p.slug, p.description, ...p.tags, p.category].join(' ').toLowerCase().includes(state.q)));
    count.textContent = `${shown.length} of ${posts.length} posts`;
    tbody.replaceChildren(...(shown.length ? shown.map((p) => h('tr', { dataset: { slug: p.slug } },
      h('td', { class: 'adm-title-cell' }, h('a', { href: href(`/admin/posts/edit/?slug=${p.slug}`) }, p.title), h('small', {}, p.slug)),
      h('td', { class: 'adm-muted hide-sm' }, p.category), h('td', { class: 'hide-sm adm-tag-cell' }, p.tags.slice(0, 3).join(', ')),
      h('td', { class: 'adm-muted' }, fmtDate(p.date)),
      h('td', {}, h('span', { class: `adm-status ${p.draft || isHiddenSubject(p.category) ? 'draft' : ''}` }, p.draft ? 'Draft' : isHiddenSubject(p.category) ? 'Hidden' : 'Published')),
      h('td', {}, h('div', { class: 'adm-row-actions' },
        h('a', { class: 'adm-btn sm ghost', href: href(`/admin/posts/edit/?slug=${p.slug}`) }, 'Edit'),
        !p.draft && !isHiddenSubject(p.category) && h('a', { class: 'adm-btn sm ghost', href: href(`/posts/${p.slug}/`), target: '_blank', rel: 'noopener' }, 'View'),
        h('button', { class: 'adm-btn sm ghost', type: 'button', onClick: () => setDraft(p, !p.draft) }, p.draft ? 'Publish' : 'Unpublish'),
        h('button', { class: 'adm-btn sm ghost', type: 'button', onClick: () => del(p) }, 'Delete')))))
      : [h('tr', {}, h('td', { colspan: 6 }, h('div', { class: 'adm-empty' }, 'No posts match.')))]));
  }
  fill();
  app.replaceChildren(h('div', { class: 'adm-page' },
    h('div', { class: 'adm-page-head' }, h('h1', { class: 'adm-h1' }, 'Posts'), h('a', { class: 'adm-btn primary', href: href('/admin/posts/new/') }, 'New post')),
    h('div', { class: 'adm-filters' }, q, status, category, count),
    h('table', { class: 'adm-table' }, h('thead', {}, h('tr', {}, [['Title'], ['Subject', 'hide-sm'], ['Tags', 'hide-sm'], ['Date'], ['Status'], ['']].map(([t, c]) => h('th', { class: c }, t)))), tbody)));
  draw();
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); } });
}
