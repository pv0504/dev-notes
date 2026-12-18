// The post metadata panel (everything that goes into the frontmatter except the title).
import { h } from './ui.js';
import { SUBJECTS } from '@/site.config';
import { slugify, isValidSlug } from '../shared/slug.mjs';
import { today } from '../shared/frontmatter.mjs';

const field = (cls, label, control, hint) => h('label', { class: `adm-label ${cls}` }, label, control, hint && h('small', {}, hint));

export function createMeta({ isNew, initial, categories, titleEl, onChange, onClose }) {
  let tags = [...(initial.tags ?? [])], slugTouched = !isNew;
  const slug = h('input', { class: 'adm-input adm-mono', value: initial.slug ?? '', readonly: !isNew, placeholder: 'url-friendly-name', onInput: () => { slugTouched = true; check(); onChange(); } });
  const slugHint = h('small', {}, isNew ? 'Becomes the file name and URL: /posts/<slug>/' : 'The slug is the URL, so it cannot be changed here.');
  const desc = h('textarea', { class: 'adm-textarea', rows: 4, placeholder: 'One or two sentences shown in lists and search results.', onInput: () => { count(); onChange(); } }, initial.description ?? '');
  const descCount = h('small', {});
  const date = h('input', { class: 'adm-input', type: 'date', value: initial.date ?? today(), onInput: onChange });
  const updated = h('input', { class: 'adm-input', type: 'date', value: initial.updated ?? '', onInput: onChange });
  const order = h('input', { class: 'adm-input', type: 'number', min: 1, step: 1, inputmode: 'numeric', placeholder: '–', value: initial.order ?? '', onInput: onChange });
  const names = [...new Set([...SUBJECTS.map((s) => s.name), ...categories])];
  const cat = h('input', { class: 'adm-input', list: 'adm-cats', value: initial.category ?? names[0] ?? '', onInput: onChange });
  const dl = h('datalist', { id: 'adm-cats' }, names.map((n) => h('option', { value: n })));
  const status = h('select', { class: 'adm-select', onChange }, h('option', { value: 'draft' }, 'Draft (only visible in admin)'), h('option', { value: 'published' }, 'Published'));
  status.value = initial.draft ? 'draft' : 'published';
  const featured = h('input', { type: 'checkbox', checked: !!initial.featured, onChange });
  const group = (title, ...fields) => h('div', { class: 'ed-group' }, h('h3', { class: 'ed-group-title' }, title), fields);
  const tagInput = h('input', { placeholder: tags.length ? '' : 'type a tag, press Enter', onKeydown: (e) => {
    if ((e.key === 'Enter' || e.key === ',') && tagInput.value.trim()) { e.preventDefault(); addTag(tagInput.value); }
    else if (e.key === 'Backspace' && !tagInput.value && tags.length) { tags.pop(); drawTags(); onChange(); }
  }, onBlur: () => { if (tagInput.value.trim()) addTag(tagInput.value); } });
  const tagBox = h('div', { class: 'ed-tagbox' });
  function addTag(t) { t = t.trim().toLowerCase().replace(/[^a-z0-9+#._-]+/g, '-').replace(/^-+|-+$/g, ''); tagInput.value = ''; if (t && !tags.includes(t)) { tags.push(t); drawTags(); onChange(); } }
  function drawTags() { tagBox.replaceChildren(...tags.map((t, i) => h('span', { class: 'adm-chip' }, t, h('button', { type: 'button', 'aria-label': `Remove ${t}`, onClick: () => { tags.splice(i, 1); drawTags(); onChange(); } }, '×'))), tagInput); }
  function count() { const n = desc.value.length; descCount.textContent = `${n} characters${n > 170 ? ' — long for a summary' : ''}`; }
  function check() { slug.style.outline = !slug.value || isValidSlug(slug.value) ? '' : '2px solid #d1383f'; slugHint.textContent = slug.value && !isValidSlug(slug.value) ? 'Use lowercase letters, numbers and single hyphens.' : (isNew ? 'Becomes the file name and URL: /posts/<slug>/' : 'The slug is the URL, so it cannot be changed here.'); }
  titleEl.addEventListener('input', () => { if (isNew && !slugTouched) { slug.value = slugify(titleEl.value); check(); } });
  drawTags(); count();
  const el = h('aside', { class: 'ed-side', 'aria-label': 'Post settings' },
    h('div', { class: 'ed-side-head' }, h('h2', {}, 'Post settings'), h('button', { class: 'adm-btn ghost sm', type: 'button', 'aria-label': 'Close post settings', onClick: () => onClose?.() }, '×')),
    group('Publishing',
      field('', 'Status', status),
      h('div', { class: 'ed-pair' }, field('', 'Date', date), field('', 'Updated', updated, 'optional')),
      field('', 'Order on this date', order, 'optional: 1, 2, 3… sets the reading order of posts with the same date'),
      h('label', { class: 'ed-check' }, featured, h('span', {}, 'Feature on the home page'))),
    group('Organisation', field('', 'Subject', [cat, dl]), field('', 'Tags', tagBox, 'Enter or comma adds a tag')),
    group('Summary and URL', field('', 'Description', [desc, descCount]), field('', 'Slug', [slug, slugHint])));
  return {
    el,
    values: () => ({ slug: slug.value.trim(), description: desc.value.trim(), date: date.value, updated: updated.value, order: order.value.trim(), category: cat.value.trim(), tags: [...tags], draft: status.value === 'draft', featured: featured.checked }),
    set(v) { slug.value = v.slug ?? slug.value; desc.value = v.description ?? ''; date.value = v.date ?? ''; updated.value = v.updated ?? ''; order.value = v.order ?? ''; cat.value = v.category ?? ''; tags = [...(v.tags ?? [])]; status.value = v.draft ? 'draft' : 'published'; featured.checked = !!v.featured; slugTouched = true; drawTags(); count(); check(); },
    setDraft(d) { status.value = d ? 'draft' : 'published'; },
    lockSlug(value) { slug.value = value; slug.readOnly = true; isNew = false; check(); },
  };
}
