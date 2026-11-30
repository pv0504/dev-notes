import { getPosts, postHref, formatDate } from '@/lib/posts';
import { url } from '@/lib/url';

// Plain-text search index consumed by the Ctrl/Cmd+K search dialog.
const toPlain = (md: string) =>
  md
    .replace(/^```.*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^>\s*\[![A-Z]+\]/gm, ' ')
    .replace(/[#>*_`|~-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function GET() {
  const posts = await getPosts();
  const index = posts.map((post) => ({
    title: post.data.title,
    description: post.data.description,
    href: url(postHref(post)),
    category: post.data.category,
    tags: post.data.tags,
    date: formatDate(post.data.date),
    headings: [...(post.body ?? '').matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1]),
    body: toPlain(post.body ?? '').slice(0, 6000),
  }));
  return new Response(JSON.stringify(index), { headers: { 'Content-Type': 'application/json' } });
}
