// Dependency-free checks used by the dev API and the production Worker before anything is written or committed.
// A malformed post would break the site build for everyone, so refuse it up front.
import { isValidSlug } from './slug.mjs';

export const MAX_POST_BYTES = 1_000_000;
export const POSTS_DIR = 'src/content/posts';

export function assertSlug(slug) {
  if (!isValidSlug(slug)) throw new HttpError(400, 'Invalid slug: use lowercase letters, numbers and single hyphens.');
  return slug;
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Minimal frontmatter reader for lists and sanity checks (the editor uses the full YAML parser). */
export function readFrontmatter(raw) {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  if (!m) return null;
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (!kv) continue;
    data[kv[1]] = readValue(kv[2]);
  }
  return data;
}

function readValue(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^"(?:[^"\\]|\\.)*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^\[.*\]$/.test(v)) {
    const items = v.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|'[^']*'|[^,\s][^,]*/g) ?? [];
    return items.map((i) => readValue(i.trim()));
  }
  return v;
}

export function validatePostText(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'Post content must be text.');
  if (Buffer_length(raw) > MAX_POST_BYTES) throw new HttpError(413, 'Post is too large.');
  const fm = readFrontmatter(raw);
  if (!fm) throw new HttpError(400, 'Post must start with a frontmatter block (---).');
  for (const key of ['title', 'description', 'category']) {
    if (typeof fm[key] !== 'string' || !fm[key].trim()) throw new HttpError(400, `Frontmatter is missing "${key}".`);
  }
  if (typeof fm.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fm.date) || Number.isNaN(Date.parse(fm.date))) throw new HttpError(400, 'Frontmatter "date" must look like 2026-12-31.');
  return fm;
}

const Buffer_length = (s) => new TextEncoder().encode(s).length;

export function summarize(slug, raw, extra = {}) {
  const fm = readFrontmatter(raw) ?? {};
  return {
    slug,
    title: typeof fm.title === 'string' ? fm.title : slug,
    description: typeof fm.description === 'string' ? fm.description : '',
    date: typeof fm.date === 'string' ? fm.date : '',
    updated: typeof fm.updated === 'string' ? fm.updated : '',
    category: typeof fm.category === 'string' ? fm.category : '',
    tags: Array.isArray(fm.tags) ? fm.tags.filter((t) => typeof t === 'string') : [],
    draft: fm.draft === true,
    featured: fm.featured === true,
    words: raw.replace(/^---[\s\S]*?\n---/, '').split(/\s+/).filter(Boolean).length,
    ...extra,
  };
}
