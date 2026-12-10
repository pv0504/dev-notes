import { h, href, fmtDate } from './ui.js';

export async function mount({ app, backend }) {
  const posts = await backend.list();
  const published = posts.filter((p) => !p.draft), drafts = posts.filter((p) => p.draft);
  const cats = new Set(posts.map((p) => p.category).filter(Boolean));
  const stat = (n, label) => h('div', { class: 'adm-stat' }, h('b', {}, n), h('span', {}, label));
  const row = (p) => h('tr', {},
    h('td', { class: 'adm-title-cell' }, h('a', { href: href(`/admin/posts/edit/?slug=${p.slug}`) }, p.title), h('small', {}, p.slug)),
    h('td', {}, p.category), h('td', { class: 'adm-mono' }, fmtDate(p.date)),
    h('td', {}, h('span', { class: `adm-badge ${p.draft ? 'draft' : 'published'}` }, p.draft ? 'Draft' : 'Published')));
  app.replaceChildren(h('div', { class: 'adm-page' },
    h('h1', { class: 'adm-h1' }, 'Dashboard'),
    h('p', { class: 'adm-sub' }, backend.mode === 'dev' ? 'Posts are Markdown files in src/content/posts. Saving writes them directly.' : 'Saving commits to GitHub and triggers your deploy workflow.'),
    h('div', { class: 'adm-actions', style: { marginBottom: '1.5rem' } },
      h('a', { class: 'adm-btn primary', href: href('/admin/posts/new/') }, '+ New post'),
      h('a', { class: 'adm-btn', href: href('/admin/posts/') }, 'All posts')),
    h('div', { class: 'adm-grid' }, stat(posts.length, 'Posts'), stat(published.length, 'Published'), stat(drafts.length, 'Drafts'), stat(cats.size, 'Subjects')),
    h('div', { class: 'adm-section-head' }, h('h2', {}, 'Recently dated')),
    posts.length ? h('table', { class: 'adm-table' }, h('tbody', {}, posts.slice(0, 6).map(row))) : h('div', { class: 'adm-empty' }, 'No posts yet. Create your first one.'),
    drafts.length ? [h('div', { class: 'adm-section-head' }, h('h2', {}, 'Drafts')), h('table', { class: 'adm-table' }, h('tbody', {}, drafts.map(row)))] : null));
}
