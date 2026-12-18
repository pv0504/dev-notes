import { getCollection, type CollectionEntry } from 'astro:content';
import { slug } from 'github-slugger';
import readingTime from 'reading-time';
import { SUBJECTS, isHiddenSubject, type Subject } from '@/site.config';

export type Post = CollectionEntry<'posts'>;

export const slugify = (s: string) => slug(s).replace(/-{2,}/g, '-');

export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', ({ data }) => !isHiddenSubject(data.category) && (import.meta.env.DEV || !data.draft));
  return posts.sort(newestFirst);
}

/**
 * Newest first. Posts with the same date are ordered by `order` (1 is read first, so it comes last here;
 * posts without one count as 0), then by file name, so the order never changes between builds.
 * Reversing this list gives the reading order.
 */
export const newestFirst = (a: Post, b: Post) =>
  b.data.date.valueOf() - a.data.date.valueOf() || (b.data.order ?? 0) - (a.data.order ?? 0) || b.id.localeCompare(a.id);

export const postHref = (post: Post) => `/posts/${post.id}/`;
/** Stable hue for subjects that are not listed in SUBJECTS. */
const hueFor = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

export const subjectFor = (name: string): Subject =>
  SUBJECTS.find((s) => s.name === name) ?? { name, slug: slugify(name), code: name.slice(0, 4).toUpperCase(), description: '', hue: hueFor(name) };
export const subjectHue = (s: Subject) => s.hue ?? hueFor(s.name);
export const categoryHref = (name: string) => `/categories/${subjectFor(name).slug}/`;
export const tagHref = (name: string) => `/tags/${slugify(name)}/`;

export function readingMinutes(post: Post): number {
  return Math.max(1, Math.round(readingTime(post.body ?? '').minutes));
}

export interface Group {
  name: string;
  slug: string;
  posts: Post[];
}

function groupBy(posts: Post[], keys: (p: Post) => string[]): Group[] {
  const map = new Map<string, Group>();
  for (const post of posts) {
    for (const name of keys(post)) {
      const s = slugify(name);
      if (!map.has(s)) map.set(s, { name, slug: s, posts: [] });
      map.get(s)!.posts.push(post);
    }
  }
  return [...map.values()].sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name));
}

/** Categories with posts, in the order of SUBJECTS, then any unlisted ones by size. */
export function groupByCategory(posts: Post[]): Group[] {
  const groups = groupBy(posts, (p) => [p.data.category]).map((g) => ({ ...g, slug: subjectFor(g.name).slug }));
  const rank = (g: Group) => {
    const i = SUBJECTS.findIndex((s) => s.name === g.name);
    return i === -1 ? SUBJECTS.length : i;
  };
  return groups.sort((a, b) => rank(a) - rank(b));
}
export const groupByTag = (posts: Post[]) => groupBy(posts, (p) => p.data.tags);

/** Posts sharing the most tags (category counts as a weaker match). */
export function relatedPosts(post: Post, all: Post[], limit = 3): Post[] {
  const tags = new Set(post.data.tags.map((t) => slugify(t)));
  return all
    .filter((p) => p.id !== post.id)
    .map((p) => {
      const shared = p.data.tags.filter((t) => tags.has(slugify(t))).length;
      const sameCat = p.data.category === post.data.category ? 0.5 : 0;
      return { p, score: shared + sameCat };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.data.date.valueOf() - a.p.data.date.valueOf())
    .slice(0, limit)
    .map((x) => x.p);
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

export const formatDate = (d: Date) => dateFmt.format(d);
export const formatShort = (d: Date) => shortFmt.format(d);
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Consecutive days with at least one post, ending today or yesterday. */
export function currentStreak(posts: Post[], today = new Date()): number {
  const days = new Set(posts.map((p) => isoDay(p.data.date)));
  const cursor = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  if (!days.has(isoDay(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(isoDay(cursor))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
