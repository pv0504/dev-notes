// Visual dialogs for the toolbar. Each returns markdown (or a model) instead of making you type syntax.
import katex from 'katex';
import { h, openModal, toast, debounce, modKey } from './ui.js';
import { CALLOUT_TYPES, calloutMarkdown, complexityMarkdown, tableMarkdown, mathInline, mathBlock, linkMarkdown, imageMarkdown } from '../shared/snippets.mjs';
import { LANGUAGES, fenceText, emptyFence } from '../shared/fence.mjs';
import { getRenderer, mountHtml } from './preview.js';

const field = (label, input, hint) => h('label', { class: 'adm-label' }, label, input, hint && h('small', {}, hint));
const input = (props = {}) => h('input', { class: 'adm-input', type: 'text', ...props });
const select = (options, value) => { const s = h('select', { class: 'adm-select' }, options.map(([v, l]) => h('option', { value: v }, l))); s.value = value; return s; };

export function linkDialog(selected = '') {
  const text = input({ value: selected, placeholder: 'Link text' }), url = input({ placeholder: 'https://… or /posts/other-post/', autofocus: true });
  return openModal({ title: 'Insert link', submitLabel: 'Insert', content: [field('Text', text), field('URL', url, 'Site pages can use /posts/slug/ — the base path is added automatically.')],
    onSubmit: () => (url.value.trim() ? linkMarkdown(text.value || url.value, url.value) : (toast('Enter a URL.', 'error'), false)) });
}

export function imageDialog(backend) {
  const url = input({ placeholder: 'https://… or choose a file below' }), alt = input({ placeholder: 'Describe the image (for accessibility)' }), title = input({ placeholder: 'Optional caption/tooltip' });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true });
  const status = h('p', { class: 'adm-help' }, `PNG, JPG, GIF or WebP up to ${backend.mode === 'dev' ? 8 : 5} MB. Uploaded files are saved to public/uploads/.`);
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    status.textContent = 'Uploading…';
    try { const r = await backend.uploadImage(file.files[0]); url.value = r.url; if (!alt.value) alt.value = file.files[0].name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '); status.textContent = `Uploaded → ${r.url}`; }
    catch (e) { status.textContent = e.message; toast(e.message, 'error'); }
  });
  return openModal({ title: 'Insert image', submitLabel: 'Insert', content: [field('Image URL', url), h('div', {}, h('button', { class: 'adm-btn', type: 'button', onClick: () => file.click() }, 'Upload from computer…'), file), status, field('Alt text', alt), field('Title', title)],
    onSubmit: () => (url.value.trim() ? imageMarkdown(alt.value, url.value, title.value) : (toast('Choose a file or enter a URL.', 'error'), false)) });
}

export function tableDialog() {
  const rows = input({ type: 'number', value: 3, min: 2, max: 30 }), cols = input({ type: 'number', value: 3, min: 1, max: 8 });
  const aligns = h('div', { class: 'adm-row', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(7rem, 1fr))' } });
  const drawAligns = () => aligns.replaceChildren(...Array.from({ length: Math.min(8, Math.max(1, +cols.value || 1)) }, (_, i) => field(`Column ${i + 1}`, select([['', 'Default'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']], ''))));
  cols.addEventListener('input', drawAligns); drawAligns();
  return openModal({ title: 'Insert table', submitLabel: 'Insert', content: [h('div', { class: 'adm-row' }, field('Rows (including header)', rows), field('Columns', cols)), aligns, h('p', { class: 'adm-help' }, 'Edit cells directly in the text afterwards.')],
    onSubmit: () => tableMarkdown(Math.min(30, Math.max(2, +rows.value || 3)), Math.min(8, Math.max(1, +cols.value || 3)), [...aligns.querySelectorAll('select')].map((s) => s.value)) });
}

export function mathDialog(selected = '') {
  const tex = h('textarea', { class: 'adm-textarea adm-mono', placeholder: 'e^{i\\pi} + 1 = 0', autofocus: true }, selected);
  const kind = select([['inline', 'Inline (inside a sentence)'], ['block', 'Block (own line, centred)']], 'block');
  const out = h('div', { style: { minHeight: '3rem', padding: '.8rem', border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'auto' } });
  const draw = () => { try { out.innerHTML = katex.renderToString(tex.value || '\\;', { displayMode: kind.value === 'block', throwOnError: false }); } catch (e) { out.textContent = e.message; } };
  tex.addEventListener('input', draw); kind.addEventListener('change', draw); draw();
  return openModal({ title: 'Insert equation (LaTeX)', submitLabel: 'Insert', content: [field('Type', kind), field('LaTeX', tex), field('Preview', out)],
    onSubmit: () => (tex.value.trim() ? (kind.value === 'block' ? mathBlock(tex.value) : mathInline(tex.value)) : (toast('Enter some LaTeX.', 'error'), false)) });
}

export function calloutDialog(type = 'note', selected = '') {
  const kind = select(CALLOUT_TYPES, type), title = input({ placeholder: 'Optional custom title' });
  const fold = select([['', 'Always visible'], ['-', 'Collapsible, closed'], ['+', 'Collapsible, open']], '');
  const body = h('textarea', { class: 'adm-textarea', rows: 5, placeholder: 'Write the content (Markdown works)…', autofocus: true }, selected);
  const time = input({ placeholder: 'O(V + E)' }), space = input({ placeholder: 'O(V)' }), notes = h('textarea', { class: 'adm-textarea', rows: 3, placeholder: 'Optional explanation' });
  const foldField = field('Visibility', fold), bodyField = field('Content', body), notesField = field('Notes', notes);
  const complexityRow = h('div', { class: 'adm-row' }, field('Time complexity', time), field('Space complexity', space));
  const sync = () => {
    const cx = kind.value === 'complexity';
    complexityRow.hidden = !cx; notesField.hidden = !cx; bodyField.hidden = cx; foldField.hidden = cx;
    if (kind.value === 'details' && !fold.value) fold.value = '-';
  };
  kind.addEventListener('change', sync); sync();
  return openModal({ title: 'Insert component', submitLabel: 'Insert', content: [field('Component', kind), field('Title', title), foldField, complexityRow, notesField, bodyField],
    onSubmit: () => kind.value === 'complexity' ? complexityMarkdown({ title: title.value, time: time.value, space: space.value, notes: notes.value })
      : calloutMarkdown({ type: kind.value, title: title.value, fold: kind.value === 'details' && !fold.value ? '-' : fold.value, body: body.value }) });
}

const STATES = ['', 'mark', 'ins', 'del'], SYMBOL = { '': '', mark: '●', ins: '+', del: '−' };

/** The visual code-block editor. `initial` = { model, code }; resolves { model, code } or null. */
export function codeDialog({ initial }) {
  const model = { ...emptyFence(), ...initial.model };
  const lineState = new Map(), notes = new Map();
  for (const k of ['mark', 'ins', 'del']) for (const n of model[k]) lineState.set(n, k);
  for (const n of model.notes) notes.set(n.line, n.text);

  const langs = LANGUAGES.some(([v]) => v === model.lang) || !model.lang ? LANGUAGES : [...LANGUAGES, [model.lang, model.lang]];
  const lang = select(langs, model.lang || 'cpp'), title = input({ value: model.title, placeholder: 'euler_tour.hpp' });
  const ln = select([['', 'Default for language'], ['true', 'Show line numbers'], ['false', 'Hide line numbers']], model.lineNumbers === undefined ? '' : String(model.lineNumbers));
  const code = h('textarea', { class: 'adm-textarea cd-code', spellcheck: 'false', autofocus: true, placeholder: 'Paste or type your code…' }, initial.code ?? '');
  const lines = h('div', { class: 'cd-lines' });
  const textMarks = h('div', { style: { display: 'grid', gap: '.4rem' } });
  const preview = h('div', { class: 'cd-preview prose' });
  const marks = [...model.textMarks];

  const codeLines = () => code.value.replace(/\n$/, '').split('\n');
  function drawLines() {
    const ls = codeLines();
    lines.replaceChildren(...ls.map((text, i) => {
      const n = i + 1;
      const btn = h('button', { class: 'cd-mark', type: 'button', title: 'Click to cycle: highlight → added → removed → none', onClick: () => {
        const next = STATES[(STATES.indexOf(lineState.get(n) ?? '') + 1) % STATES.length]; if (next) lineState.set(n, next); else lineState.delete(n);
        row.dataset.state = next; btn.textContent = SYMBOL[next]; refresh();
      } }, SYMBOL[lineState.get(n) ?? '']);
      const note = h('input', { class: 'note', placeholder: 'Add a note…', value: notes.get(n) ?? '', onInput: (e) => { if (e.target.value.trim()) notes.set(n, e.target.value); else notes.delete(n); refresh(); } });
      const row = h('div', { class: 'cd-line', dataset: { state: lineState.get(n) ?? '' } }, h('span', { class: 'n' }, n), btn, h('span', { class: 't', title: text }, text || ' '), note);
      return row;
    }));
  }
  function drawMarks() {
    textMarks.replaceChildren(...marks.map((m, i) => h('div', { class: 'cd-textrow' },
      input({ value: m.text, placeholder: 'text to highlight, e.g. tin[u]', onInput: (e) => { m.text = e.target.value; refresh(); } }),
      (() => { const s = select([['mark', 'Highlight'], ['ins', 'Added'], ['del', 'Removed']], m.kind); s.addEventListener('change', () => { m.kind = s.value; refresh(); }); return s; })(),
      h('button', { class: 'adm-btn sm ghost', type: 'button', 'aria-label': 'Remove', onClick: () => { marks.splice(i, 1); drawMarks(); refresh(); } }, '×'))));
  }
  const collect = () => {
    const count = codeLines().length, pick = (k) => [...lineState].filter(([n, s]) => s === k && n <= count).map(([n]) => n).sort((a, b) => a - b);
    return { model: { ...model, lang: lang.value, title: title.value.trim(), lineNumbers: ln.value === '' ? undefined : ln.value === 'true', mark: pick('mark'), ins: pick('ins'), del: pick('del'),
      textMarks: marks.filter((m) => m.text.trim()), notes: [...notes].filter(([n, t]) => n <= count && t.trim()).map(([line, text]) => ({ line, text })).sort((a, b) => a.line - b.line) }, code: code.value.replace(/\n$/, '') };
  };
  let seq = 0;
  const refresh = debounce(async () => {
    const mine = ++seq, { model: m, code: c } = collect();
    if (!c.trim()) { preview.innerHTML = '<p class="adm-help">The preview appears here.</p>'; return; }
    try { const html = await (await getRenderer())(fenceText(m, c)); if (mine === seq) mountHtml(preview, html); } catch (e) { preview.textContent = String(e.message ?? e); }
  }, 250);
  code.addEventListener('input', () => { drawLines(); refresh(); });
  for (const el of [lang, title, ln]) el.addEventListener('input', refresh);
  code.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); } });
  drawLines(); drawMarks(); refresh();
  const left = h('div', { style: { display: 'grid', gap: '.8rem', alignContent: 'start' } },
    h('div', { class: 'adm-row' }, field('Language', lang), field('Filename / title', title)), field('Line numbers', ln), field('Code', code),
    field('Lines', lines, 'Click the square to highlight a line (blue), mark it added (green +) or removed (red −). Type a note to show it beside the line.'));
  const right = h('div', { style: { display: 'grid', gap: '.8rem', alignContent: 'start', minWidth: 0 } },
    field('Highlight specific text', h('div', { style: { display: 'grid', gap: '.4rem' } }, textMarks, h('button', { class: 'adm-btn sm', type: 'button', style: { justifySelf: 'start' }, onClick: () => { marks.push({ text: '', kind: 'mark' }); drawMarks(); } }, '+ Add text highlight'))),
    field('Live preview (same renderer as the published blog)', preview));
  return openModal({ title: initial.editing ? 'Edit code block' : 'Insert code block', wide: true, submitLabel: initial.editing ? 'Update' : 'Insert', content: h('div', { class: 'cd' }, left, right),
    onSubmit: () => { const r = collect(); if (!r.code.trim()) { toast('Add some code first.', 'error'); return false; } return r; } });
}

export function shortcutsDialog(rows) {
  return openModal({ title: 'Keyboard shortcuts', submitLabel: 'Close', hideCancel: true,
    content: h('table', { class: 'adm-table' }, h('tbody', {}, rows.map(([keys, what]) => h('tr', {}, h('td', {}, h('kbd', { class: 'adm-kbd' }, keys.replace('Mod', modKey))), h('td', {}, what))))) });
}
