import { isHiddenSubject } from '@/site.config';
import { h, href, fmtDate } from './ui.js';

export async function mount({ app, backend }) {
  const posts = await backend.list();
  const published = posts.filter((p) => !p.draft), drafts = posts.filter((p) => p.draft);
  const cats = new Set(posts.map((p) => p.category).filter(Boolean));
  const stat = (n, label) => h('li', {}, h('b', {}, n), h('span', {}, label));
  const row = (p) => h('tr', {},
    h('td', { class: 'adm-title-cell' }, h('a', { href: href(`/admin/posts/edit/?slug=${p.slug}`) }, p.title), h('small', {}, p.slug)),
    h('td', { class: 'adm-muted hide-sm' }, p.category), h('td', { class: 'adm-muted' }, fmtDate(p.date)),
    h('td', { style: { textAlign: 'right' } }, h('span', { class: `adm-status ${p.draft || isHiddenSubject(p.category) ? 'draft' : ''}` }, p.draft ? 'Draft' : isHiddenSubject(p.category) ? 'Hidden' : 'Published')));
  const table = (list) => h('table', { class: 'adm-table' }, h('tbody', {}, list.map(row)));
  app.replaceChildren(h('div', { class: 'adm-page' },
    h('div', { class: 'adm-page-head' },
      h('div', {}, h('h1', { class: 'adm-h1' }, 'Dashboard'),
        h('p', { class: 'adm-sub' }, backend.mode === 'dev' ? 'Posts are Markdown files in src/content/posts. Saving writes them directly.' : 'Saving commits to GitHub and triggers your deploy workflow.')),
      h('a', { class: 'adm-btn primary', href: href('/admin/posts/new/') }, 'New post')),
    h('ul', { class: 'adm-summary', 'aria-label': 'Summary' }, stat(published.length, 'Published'), stat(drafts.length, drafts.length === 1 ? 'Draft' : 'Drafts'), stat(cats.size, cats.size === 1 ? 'Subject' : 'Subjects')),
    drafts.length ? [h('div', { class: 'adm-section-head' }, h('h2', {}, 'Drafts in progress')), table(drafts)] : null,
    h('div', { class: 'adm-section-head' }, h('h2', {}, 'Recent posts'), h('a', { href: href('/admin/posts/') }, `All ${posts.length} posts →`)),
    posts.length ? table(posts.slice(0, 6)) : h('div', { class: 'adm-empty' }, 'No posts yet. Create your first one.')));
}
