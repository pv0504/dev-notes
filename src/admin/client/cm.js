// CodeMirror wrapper: a Markdown editor plus the text-editing helpers the toolbar uses.
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, drawSelection, highlightActiveLine, placeholder, Decoration, ViewPlugin } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxHighlighting, HighlightStyle, syntaxTree } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { findFenceAt } from '../shared/fence.mjs';

const style = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '700', fontSize: '1.25em', color: 'var(--text)' }, { tag: t.heading2, fontWeight: '700', fontSize: '1.15em', color: 'var(--text)' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '700', color: 'var(--text)' },
  { tag: t.strong, fontWeight: '700', color: 'var(--text)' }, { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: 'var(--accent-text)' }, { tag: t.url, color: 'var(--accent-text)', textDecoration: 'underline' },
  { tag: t.monospace, color: 'var(--accent-text)' }, { tag: t.quote, color: 'var(--muted)' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: 'var(--faint)' }, { tag: t.strikethrough, textDecoration: 'line-through' },
]);

const fences = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = this.build(view); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
  build(view) {
    const out = new Map();
    for (const { from, to } of view.visibleRanges) syntaxTree(view.state).iterate({ from, to, enter: (n) => {
      if (n.name !== 'FencedCode') return;
      const a = view.state.doc.lineAt(n.from).number, b = view.state.doc.lineAt(n.to).number;
      for (let i = a; i <= b; i++) out.set(i, 'cm-fence' + (i === a ? ' cm-fence-first' : '') + (i === b ? ' cm-fence-last' : ''));
    } });
    return Decoration.set([...out].sort((x, y) => x[0] - y[0]).map(([i, cls]) => Decoration.line({ class: cls }).range(view.state.doc.line(i).from)));
  }
}, { decorations: (v) => v.decorations });

export function createEditor(parent, { doc = '', onChange, onSelection, keys = [], onPasteFiles }) {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [history(), drawSelection(), highlightActiveLine(), EditorView.lineWrapping, markdown(), syntaxHighlighting(style), fences,
        placeholder('Start writing… use the toolbar for headings, code blocks, callouts and equations.'),
        keymap.of([...keys, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange?.(); if (u.selectionSet || u.docChanged) onSelection?.(); }),
        EditorView.domEventHandlers({
          paste: (e) => { const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); onPasteFiles?.(f); return true; } },
          drop: (e) => { const f = [...(e.dataTransfer?.files ?? [])].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); onPasteFiles?.(f); return true; } },
        })],
    }),
  });
  const doc_ = () => view.state.doc;
  const sel = () => { const { from, to } = view.state.selection.main; return { from, to, text: doc_().sliceString(from, to) }; };
  const dispatch = (changes, selection) => { view.dispatch({ changes, selection, scrollIntoView: true }); view.focus(); };
  const c = {
    view, sel, focus: () => view.focus(),
    getValue: () => doc_().toString(),
    setValue(v) { view.dispatch({ changes: { from: 0, to: doc_().length, insert: v } }); },
    cursorFence() { return findFenceAt(c.getValue(), view.state.selection.main.head); },
    replace(from, to, text, selFrom = from + text.length, selTo = selFrom) { dispatch({ from, to, insert: text }, { anchor: selFrom, head: selTo }); },
    insertInline(text) { const { from, to } = sel(); c.replace(from, to, text); },
    wrap(before, after = before, hint = 'text') {
      const { from, to, text } = sel(), d = doc_();
      if (from !== to && d.sliceString(from - before.length, from) === before && d.sliceString(to, to + after.length) === after) {
        dispatch([{ from: to, to: to + after.length }, { from: from - before.length, to: from }], { anchor: from - before.length, head: to - before.length }); return;
      }
      const inner = from === to ? hint : text;
      c.replace(from, to, before + inner + after, from + before.length, from + before.length + inner.length);
    },
    setHeading(level) {
      const line = doc_().lineAt(sel().from), m = /^(#{1,6})\s+/.exec(line.text), cur = m ? m[1].length : 0;
      const text = line.text.replace(/^#{1,6}\s+/, ''), next = cur === level || level === 0 ? text : '#'.repeat(level) + ' ' + text;
      dispatch({ from: line.from, to: line.to, insert: next }, { anchor: line.from + next.length });
    },
    toggleLines(kind) {   // 'ul' | 'ol' | 'task' | 'quote'
      const d = doc_(), { from, to } = sel(), a = d.lineAt(from).number, b = d.lineAt(to).number;
      const re = { ul: /^\s*[-*+]\s+(?!\[[ xX]\]\s)/, task: /^\s*[-*+]\s+\[[ xX]\]\s+/, ol: /^\s*\d+\.\s+/, quote: /^>\s?/ }[kind];
      const lines = []; for (let i = a; i <= b; i++) lines.push(d.line(i));
      const all = lines.every((l) => re.test(l.text) || !l.text.trim());
      const changes = lines.map((l, i) => ({ from: l.from, to: l.to, insert: all ? l.text.replace(re, '') : (kind === 'ul' ? '- ' : kind === 'task' ? '- [ ] ' : kind === 'ol' ? `${i + 1}. ` : '> ') + l.text.replace(/^\s*(?:[-*+](?:\s+\[[ xX]\])?|\d+\.|>)\s?/, '') }));
      const mapped = view.state.changes(changes), head = mapped.mapPos(to, 1);
      dispatch(changes, { anchor: from === to ? head : mapped.mapPos(from, -1), head });   // keep the cursor after the new marker
    },
    undo() { undo(view); view.focus(); },
    redo() { redo(view); view.focus(); },
    /** Puts [^n] at the cursor and its definition at the end of the post, ready to type. */
    insertFootnote() {
      const text = c.getValue(), { to } = sel(), end = text.trimEnd().length;
      const n = Math.max(0, ...[...text.matchAll(/\[\^(\d+)\]/g)].map((m) => +m[1])) + 1, ref = `[^${n}]`;
      const at = Math.min(to, end), definition = `\n\n${ref}: `;
      dispatch([{ from: at, insert: ref }, { from: end, to: text.length, insert: definition }], { anchor: end + ref.length + definition.length });
    },
    insertBlock(text) {
      const d = doc_(), { from, to } = sel(), line = d.lineAt(to);
      const atEmpty = !line.text.trim() && from === to;
      const start = atEmpty ? line.from : line.to, end = atEmpty ? line.to : line.to;
      const before = atEmpty ? (line.number > 1 && d.line(line.number - 1).text.trim() ? '\n' : '') : '\n\n';
      const after = line.number < d.lines && d.line(line.number + 1).text.trim() ? '\n\n' : '\n';
      const insert = before + text + after;
      dispatch({ from: start, to: end, insert }, { anchor: start + before.length + text.length });
    },
    scrollFraction() { const s = view.scrollDOM; return s.scrollTop / Math.max(1, s.scrollHeight - s.clientHeight); },
  };
  return c;
}
