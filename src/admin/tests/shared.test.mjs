import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { slugify, isValidSlug, uniqueSlug } from '../shared/slug.mjs';
import { parsePost, updatePost, createPostText, validateData } from '../shared/frontmatter.mjs';
import { parseFenceInfo, buildFenceInfo, fenceText, findFenceAt, parseRanges, formatRanges, emptyFence } from '../shared/fence.mjs';
import { calloutMarkdown, complexityMarkdown, tableMarkdown, mathBlock, mathInline, imageMarkdown } from '../shared/snippets.mjs';
import { summarize, validatePostText, readFrontmatter, assertSlug } from '../shared/validate.mjs';

const DIR = new URL('../../content/posts/', import.meta.url).pathname;
const posts = readdirSync(DIR).filter((f) => f.endsWith('.md')).map((f) => [f.replace(/\.md$/, ''), readFileSync(join(DIR, f), 'utf8')]);

test('there are existing posts to check against', () => assert.ok(posts.length >= 10));

test('slugify and slug rules', () => {
  assert.equal(slugify('Euler Tour Trees'), 'euler-tour-trees');
  assert.equal(slugify('  C++ & Rust: a "comparison"!  '), 'cpp-and-rust-a-comparison');
  assert.equal(slugify('Café déjà vu'), 'cafe-deja-vu');
  for (const ok of ['a', 'euler-tour-trees', 'x1-y2']) assert.ok(isValidSlug(ok), ok);
  for (const bad of ['', '../etc/passwd', 'a/b', 'A', 'a--b', '-a', 'a-', '.hidden', 'a b', 'x'.repeat(101), 'a.md', null, 5]) assert.ok(!isValidSlug(bad), String(bad));
  assert.throws(() => assertSlug('../x'));
  assert.equal(uniqueSlug('a', ['a', 'a-2']), 'a-3');
});

test('every existing post round-trips byte for byte when nothing is edited', () => {
  for (const [slug, raw] of posts) {
    const p = parsePost(raw);
    assert.deepEqual(p.errors, [], slug);
    assert.equal(updatePost(p, p.data, p.body), raw, `${slug} changed on a no-op save`);
  }
});

test('every existing post satisfies the content schema', () => {
  for (const [slug, raw] of posts) assert.deepEqual(validateData(parsePost(raw).data), [], slug);
});

test('editing one field rewrites only that line', () => {
  const [, raw] = posts.find(([s]) => s === 'unique-ptr');
  const p = parsePost(raw);
  const lineDiff = (a, b) => { const x = a.split('\n'), y = b.split('\n'); return { removed: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) }; };
  let out = updatePost(p, { ...p.data, title: 'A new title' }, p.body);
  let d = lineDiff(raw, out);
  assert.deepEqual(d.added, ['title: "A new title"']); assert.equal(d.removed.length, 1);
  out = updatePost(p, { ...p.data, draft: true }, p.body);
  d = lineDiff(raw, out); assert.deepEqual(d.added, ['draft: true']); assert.deepEqual(d.removed, []);
  const { featured, ...noFeatured } = p.data;
  out = updatePost(p, noFeatured, p.body); d = lineDiff(raw, out);
  assert.deepEqual(d.added, []); assert.equal(d.removed.length, 1); assert.match(d.removed[0], /^featured:/);
  out = updatePost(p, { ...p.data, tags: ['one', 'two "quoted"'] }, p.body);
  assert.match(out, /tags: \["one", "two \\"quoted\\""\]/);
  assert.deepEqual(parsePost(out).data.tags, ['one', 'two "quoted"']);
  const body = p.body + '\nExtra paragraph.\n';
  assert.equal(updatePost(p, p.data, body), raw + '\nExtra paragraph.\n');
});

test('publish and unpublish toggle draft without disturbing the rest', () => {
  const raw = posts[0][1]; const p = parsePost(raw);
  const drafted = updatePost(p, { ...p.data, draft: true }, p.body);
  const p2 = parsePost(drafted); assert.equal(p2.data.draft, true);
  const { draft, ...rest } = p2.data;
  const published = updatePost(p2, rest, p2.body);
  assert.equal(published, raw);
});

test('a new post is written in the same style as existing ones and parses back', () => {
  const data = { title: 'Ünïcode: "quotes", colons & #hashes', description: "It's got apostrophes, too.", date: '2026-12-07', category: 'Algorithms', tags: ['graphs', 'euler-tour'], draft: true };
  const text = createPostText(data, '\n\nHello **world**.\n');
  assert.match(text, /^---\ntitle: "Ünïcode/); assert.match(text, /\ndate: 2026-12-07\n/); assert.match(text, /\ntags: \["graphs", "euler-tour"\]\n/);
  const p = parsePost(text);
  assert.deepEqual(p.data, data); assert.equal(p.body, '\nHello **world**.\n');
  assert.deepEqual(validateData(p.data), []);
  assert.ok(validateData({ ...data, title: ' ' }).length && validateData({ ...data, date: '12/07/2026' }).length && validateData({ ...data, tags: 'x' }).length);
});

test('Windows line endings survive', () => {
  const raw = posts[0][1].replace(/\n/g, '\r\n'); const p = parsePost(raw);
  assert.equal(p.eol, '\r\n'); assert.equal(updatePost(p, p.data, p.body), raw);
});

test('line ranges', () => {
  assert.deepEqual(parseRanges('1,3-5, 9'), [1, 3, 4, 5, 9]);
  assert.equal(formatRanges([9, 1, 3, 4, 5, 3]), '1,3-5,9');
});

test('code fence info: build and parse', () => {
  const m = { ...emptyFence(), lang: 'cpp', title: 'euler_tour.hpp', lineNumbers: true, mark: [18, 22], ins: [5], del: [6, 7], textMarks: [{ text: 'tin', kind: 'mark' }, { text: 'old', kind: 'del' }],
    notes: [{ line: 22, text: 'Leaving a node' }, { line: 18, text: 'Entering a node' }] };
  const info = buildFenceInfo(m);
  assert.equal(info, 'cpp title="euler_tour.hpp" showLineNumbers mark={18,22} ins={5} del={6-7} "tin" del="old" note="18|Entering a node" note="22|Leaving a node"');
  const back = parseFenceInfo(info);
  assert.deepEqual({ ...back, notes: back.notes }, { ...m, notes: [...m.notes].sort((a, b) => a.line - b.line) });
  assert.equal(buildFenceInfo(back), info);
});

test('unknown fence options are preserved, titles cannot break out of their quotes', () => {
  const back = parseFenceInfo('ts frame="terminal" collapse={1-3} mark={2}');
  assert.deepEqual(back.extra, ['frame="terminal"', 'collapse={1-3}']);
  assert.equal(buildFenceInfo(back), 'ts mark={2} frame="terminal" collapse={1-3}');
  assert.equal(buildFenceInfo({ ...emptyFence(), lang: 'c', title: 'a "b"\nc' }), "c title=\"a 'b' c\"");
});

test('every code fence in the existing posts is understood and rebuilds equivalently', () => {
  let count = 0, withOptions = 0;
  for (const [slug, raw] of posts) {
    for (const m of raw.matchAll(/^```(.*)$/gm)) {
      const info = m[1].trim(); if (!info) continue;       // closing fences
      const model = parseFenceInfo(info); count++;
      if (info.includes(' ')) withOptions++;
      assert.deepEqual(parseFenceInfo(buildFenceInfo(model)), model, `${slug}: ${info}`);
      // `sketch` on a mermaid block is read by remark-mermaid (hand-drawn diagram), not by Expressive Code.
      const extra = model.lang === 'mermaid' ? model.extra.filter((o) => o !== 'sketch') : model.extra;
      assert.deepEqual(extra, [], `${slug}: unrecognised options in "${info}"`);
    }
  }
  assert.ok(count > 40 && withOptions > 8, `checked ${count} fences (${withOptions} with options)`);
});

test('fenceText survives backticks inside code and findFenceAt locates a block', () => {
  const t = fenceText({ ...emptyFence(), lang: 'md' }, 'a ```inner``` b');
  assert.ok(t.startsWith('````md'));
  const doc = 'intro\n\n```cpp title="x.cpp" mark={2}\nint a;\nint b;\n```\n\nafter\n';
  const f = findFenceAt(doc, doc.indexOf('int b'));
  assert.equal(f.info, 'cpp title="x.cpp" mark={2}'); assert.equal(f.code, 'int a;\nint b;');
  assert.equal(doc.slice(f.from, f.to), '```cpp title="x.cpp" mark={2}\nint a;\nint b;\n```');
  assert.equal(findFenceAt(doc, 2), null); assert.equal(findFenceAt(doc, doc.indexOf('after')), null);
});

test('toolbar snippets', () => {
  assert.equal(calloutMarkdown({ type: 'tip', title: 'Rule of thumb', body: 'Line one\n\nLine two' }), '> [!TIP] Rule of thumb\n> Line one\n>\n> Line two');
  assert.equal(calloutMarkdown({ type: 'note', fold: '-', title: 'More', body: 'x' }), '> [!NOTE]- More\n> x');
  assert.equal(calloutMarkdown({ type: 'details', fold: '+', title: 'Proof', body: 'x' }), '> [!DETAILS]+ Proof\n> x');
  assert.equal(complexityMarkdown({ time: 'O(V + E)', space: 'O(V)' }), '> [!COMPLEXITY]\n> **Time:** O(V + E)\n>\n> **Space:** O(V)');
  assert.equal(tableMarkdown(3, 2, ['left', 'right']), '| Column 1 | Column 2 |\n| :--- | ---: |\n|     |     |\n|     |     |');
  assert.equal(mathBlock(' x^2 '), '$$\nx^2\n$$'); assert.equal(mathInline('x^2'), '$$x^2$$');
  assert.equal(imageMarkdown('alt', '/uploads/a.png', 'T "q"'), '![alt](/uploads/a.png "T \'q\'")');
});

test('the dependency-free reader agrees with the full YAML parser on every post', () => {
  for (const [slug, raw] of posts) {
    const full = parsePost(raw).data, s = summarize(slug, raw);
    assert.equal(s.title, full.title, slug); assert.equal(s.category, full.category); assert.equal(s.date, full.date);
    assert.deepEqual(s.tags, full.tags ?? []); assert.equal(s.draft, full.draft === true); assert.equal(s.featured, full.featured === true);
    assert.doesNotThrow(() => validatePostText(raw), slug);
  }
});

test('server-side validation refuses broken posts', () => {
  for (const bad of ['no frontmatter', '---\ntitle: "x"\n---\nbody', '---\ntitle: "x"\ndescription: "d"\ndate: soon\ncategory: "c"\n---\n', 12, 'x'.repeat(1_100_000)]) assert.throws(() => validatePostText(bad));
  assert.equal(readFrontmatter('---\ntags: ["a", \'b\', c]\n---\n').tags.join(), 'a,b,c');
});
