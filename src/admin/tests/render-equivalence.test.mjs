// The editor preview must produce the same HTML as the published site. This renders every post's Markdown with the
// preview pipeline and compares it with the HTML Astro actually built (run `npm run build` first; skipped otherwise).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRenderer } from '../shared/render.mjs';
import { splitPost } from '../shared/frontmatter.mjs';

const POSTS = new URL('../../content/posts/', import.meta.url).pathname;
const DIST = new URL('../../../dist/posts/', import.meta.url).pathname;
const render = createRenderer();
// Published pages load Expressive Code's CSS/JS as external files; the preview embeds them. Ignore those assets.
const norm = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<link\b[^>]*>/g, '').replace(/>\s+</g, '><').trim();
const published = (slug) => {
  const h = readFileSync(`${DIST}${slug}/index.html`, 'utf8');
  const open = h.match(/<div class="prose"[^>]*>/);
  return h.slice(h.indexOf(open[0]) + open[0].length).split(/<footer class="post-foot"/)[0].replace(/<\/div>\s*$/, '');
};

test('preview HTML equals published HTML for every existing post', { skip: !existsSync(DIST) && 'dist/ not built' }, async () => {
  const slugs = readdirSync(POSTS).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).filter((s) => existsSync(`${DIST}${s}/index.html`));
  assert.ok(slugs.length >= 10);
  for (const slug of slugs) {
    const body = splitPost(readFileSync(`${POSTS}${slug}.md`, 'utf8')).body;
    assert.equal(norm(await render(body)), norm(published(slug)), `${slug} renders differently in the preview`);
  }
});

test('new features render: math, extra callouts, folding, line notes, base-path links', async () => {
  const r = createRenderer({ base: '/dev-notes/' });
  const html = await r([
    'Inline $$x^2$$ and $5 stays text.', '', '$$', '\\sum_i i', '$$', '',
    '> [!EXAMPLE] Worked', '> body', '', '> [!COMPLEXITY]', '> **Time:** O(n)', '', '> [!NOTE]- Folded', '> hidden', '', '> [!DETAILS]+ Open', '> shown', '',
    '```cpp title="a.cpp" mark={1} note="1|Entering"', 'int x;', '```', '', '![alt](/uploads/a.png) [post](/posts/x/) [ext](https://example.com)',
  ].join('\n'));
  assert.equal((html.match(/class="katex"/g) ?? []).length, 2); assert.match(html, /\$5 stays text/);
  assert.match(html, /<aside class="callout callout-example"/); assert.match(html, /<aside class="callout callout-complexity"/);
  assert.match(html, /<details class="callout callout-note">\s*<summary class="callout-title" data-kind="Note">Folded/); assert.match(html, /<details class="callout callout-details" open>/);
  assert.match(html, /<span class="ec-note">Entering<\/span>/); assert.match(html, /<figcaption class="header">[\s\S]*a\.cpp/);
  assert.match(html, /src="\/dev-notes\/uploads\/a\.png"/); assert.match(html, /href="\/dev-notes\/posts\/x\/"/); assert.match(html, /href="https:\/\/example\.com"[^>]*target="_blank"/);
});
