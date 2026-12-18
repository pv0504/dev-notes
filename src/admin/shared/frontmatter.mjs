// Reading and writing post files without disturbing what the author did not touch.
//
// Saving an existing post patches the YAML text in place: only the keys that changed are rewritten,
// everything else (order, quoting, comments, spacing) stays byte-for-byte identical.
import { parseDocument } from 'yaml';

const FM_RE = /^(---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*)(\r?\n|$)/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEY_ORDER = ['title', 'description', 'date', 'updated', 'order', 'category', 'tags', 'draft', 'featured'];

export function splitPost(raw) {
  const m = FM_RE.exec(raw);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  if (!m) return { head: '', yaml: null, tail: '', sep: '', body: raw, eol };
  return { head: m[1], yaml: m[2], tail: m[3], sep: m[4], body: raw.slice(m[0].length), eol };
}

export function parsePost(raw) {
  const parts = splitPost(raw);
  if (parts.yaml === null) return { ...parts, data: {}, errors: ['The file has no frontmatter block.'], doc: null };
  const doc = parseDocument(parts.yaml);
  const errors = doc.errors.map((e) => e.message.split('\n')[0]);
  const data = errors.length ? {} : (doc.toJS() ?? {});
  return { ...parts, data, errors, doc };
}

export function formatValue(value) {
  if (Array.isArray(value)) return `[${value.map(formatValue).join(', ')}]`;
  if (typeof value === 'string') return DATE_RE.test(value) ? value : JSON.stringify(value);
  if (value === null || value === undefined) return 'null';
  return String(value);
}

const formatPair = (key, value) => `${key}: ${formatValue(value)}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Compose a brand-new post file. */
export function createPostText(data, body, eol = '\n') {
  const keys = [...KEY_ORDER.filter((k) => k in data), ...Object.keys(data).filter((k) => !KEY_ORDER.includes(k))];
  const lines = keys.filter((k) => data[k] !== undefined).map((k) => formatPair(k, data[k]));
  return `---${eol}${lines.join(eol)}${eol}---${eol}${eol}${body.replace(/^\s+/, '')}`.replace(/\s*$/, '') + eol;
}

/** Apply `data` and `body` to an existing parsed post, rewriting only what changed. */
export function updatePost(parsed, data, body) {
  if (!parsed.doc) return createPostText(data, body, parsed.eol);
  const { doc, yaml: src, eol } = parsed;
  const orig = parsed.data;
  const edits = []; // { start, end, text }
  const pairs = doc.contents?.items ?? [];
  const lineStart = (i) => src.lastIndexOf('\n', i - 1) + 1;
  const lineEndAfter = (i) => { const n = src.indexOf('\n', Math.max(0, i - 1)); return n === -1 ? src.length : n + 1; };

  const present = new Set();
  for (const pair of pairs) {
    const key = String(pair.key?.value ?? pair.key);
    present.add(key);
    const vEnd = pair.value?.range?.[1] ?? pair.key.range[1];
    if (!(key in data)) {
      edits.push({ start: lineStart(pair.key.range[0]), end: Math.min(src.length, lineEndAfter(vEnd)), text: '' });
    } else if (!same(orig[key], data[key])) {
      edits.push({ start: pair.key.range[0], end: vEnd, text: formatPair(key, data[key]).trimEnd() });
    }
  }
  const added = Object.keys(data).filter((k) => !present.has(k) && data[k] !== undefined);
  added.sort((a, b) => KEY_ORDER.indexOf(a) - KEY_ORDER.indexOf(b));
  let out = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (added.length) out = out.replace(/\s*$/, '') + eol + added.map((k) => formatPair(k, data[k])).join(eol);
  out = out.replace(/\r?\n$/, '');
  const cleaned = out.split('\n').filter((l, i, a) => !(l === '' && (i === 0 || i === a.length - 1))).join('\n');
  return parsed.head + cleaned + parsed.tail + (parsed.sep || eol) + body;
}

/** Same checks as the Astro content schema (src/content.config.ts). */
export function validateData(d) {
  const errors = [];
  const text = (k, label) => { if (typeof d[k] !== 'string' || !d[k].trim()) errors.push(`${label} is required.`); };
  text('title', 'Title'); text('description', 'Description'); text('category', 'Category');
  const date = (k, label, required) => {
    if (d[k] === undefined) { if (required) errors.push(`${label} is required.`); return; }
    if (typeof d[k] !== 'string' || !DATE_RE.test(d[k]) || Number.isNaN(Date.parse(d[k]))) errors.push(`${label} must be a date like 2026-12-31.`);
  };
  date('date', 'Date', true); date('updated', 'Updated date', false);
  if (d.tags !== undefined && !(Array.isArray(d.tags) && d.tags.every((t) => typeof t === 'string' && t.trim()))) errors.push('Tags must be a list of words.');
  for (const k of ['draft', 'featured']) if (d[k] !== undefined && typeof d[k] !== 'boolean') errors.push(`${k} must be true or false.`);
  if (d.order !== undefined && !(Number.isInteger(d.order) && d.order > 0)) errors.push('Order must be a whole number from 1 up.');
  return errors;
}

export const isDraft = (data) => data.draft === true;
/** Today's date where the author is (toISOString alone would give the UTC date). */
export const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
