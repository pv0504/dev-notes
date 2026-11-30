#!/usr/bin/env node
// Scaffold a new article.
//   npm run new -- "Understanding std::unique_ptr"
//   npm run new -- "Title" --category "Memory & Ownership" --tags "smart-pointers,raii"
//   npm run new            (asks interactively)
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const dir = join(process.cwd(), 'src/content/posts');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};

let category = flag('category');
let tags = flag('tags');
const draft = args.includes('--draft');
let title = args.filter((a) => a !== '--draft').join(' ').trim();

const existingCategories = [
  ...new Set(
    (existsSync(dir) ? readdirSync(dir) : [])
      .filter((f) => f.endsWith('.md'))
      .map((f) => readFileSync(join(dir, f), 'utf8').match(/^category:\s*['"]?(.+?)['"]?\s*$/m)?.[1])
      .filter(Boolean),
  ),
];

if (!title || !category) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  if (!title) title = (await rl.question('Title: ')).trim();
  if (!category) {
    if (existingCategories.length) console.log(`Existing categories: ${existingCategories.join(', ')}`);
    category = (await rl.question('Category: ')).trim() || 'Language';
  }
  if (tags === undefined) tags = (await rl.question('Tags (comma separated): ')).trim();
  rl.close();
}
if (!title) {
  console.error('A title is required.');
  process.exit(1);
}

const slug = title
  .toLowerCase()
  .replace(/std::/g, '')
  .replace(/c\+\+/g, 'cpp')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 70);

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const tagList = (tags ?? '')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
const q = (s) => JSON.stringify(s);

const file = join(dir, `${slug}.md`);
if (existsSync(file)) {
  console.error(`Already exists: ${file}`);
  process.exit(1);
}

const body = `---
title: ${q(title)}
description: ${q('One or two sentences shown on cards, in search and in link previews.')}
date: ${date}
category: ${q(category)}
tags: [${tagList.map(q).join(', ')}]
draft: ${draft}
---

Open with the problem or question this article answers.

## The idea

Explain the concept in your own words.

\`\`\`cpp title="example.cpp"
#include <iostream>

int main() {
    std::cout << "hello\\n";
}
\`\`\`

\`\`\`bash
g++ -std=c++20 -Wall -Wextra -O2 example.cpp -o example && ./example
\`\`\`

> [!TIP]
> Something worth remembering.

## Takeaways

- Point one
- Point two
`;

mkdirSync(dir, { recursive: true });
writeFileSync(file, body);
console.log(`Created src/content/posts/${slug}.md`);
