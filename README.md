# Dev Notes

A personal computer science and software engineering journal built with [Astro](https://astro.build). Articles are Markdown files; pushing to `main` rebuilds and deploys the site to GitHub Pages.

## Stack

| Piece | Choice | Why |
| --- | --- | --- |
| Framework | Astro 7 (static output) | Ships zero JS by default, Markdown content collections with typed frontmatter |
| Code blocks | Expressive Code (Shiki) | VS Code quality highlighting, copy button, file titles, terminal frames, line highlights |
| Search | Fuse.js over a build-time `search.json` | Fully static, fuzzy, no third-party service |
| Fonts | Calibri Light (headings, article body) and Consolas (code) with free stand-ins, Source Sans 3 (interface); readers can switch fonts; self-hosted via Fontsource | No Google Fonts request, consistent rendering |
| Styling | Plain CSS with custom properties | No build-time CSS framework, easy theming |
| Hosting | GitHub Pages via GitHub Actions | Free, deploys on every push |

## Project layout

```
.github/workflows/deploy.yml   build + deploy to GitHub Pages on push to main
astro.config.mjs               site/base, markdown plugins, integrations
ec.config.mjs                  code block themes and styling
scripts/new-post.mjs           `npm run new` article scaffolder
public/                        static files copied as-is (favicon, images)
src/
  site.config.ts               title, author, nav, social links, SUBJECTS (categories)
  content.config.ts            frontmatter schema for articles
  content/posts/*.md           THE ARTICLES
  components/                  Header, Footer, PostCard, SubjectIndex, FeaturedPost, SearchModal, Toc, ...
  layouts/                     BaseLayout (shell) and PostLayout (article page)
  lib/                         post helpers (sorting, grouping, related posts), url helper
  pages/                       routes: /, /articles, /posts/[slug], /categories, /tags, /archive, /about
  plugins/                     remark callouts + mermaid blocks, rehype heading anchors + table wrappers
  styles/                      global.css (tokens, shared UI), prose.css (article typography)
```

## Local development

Requires Node 22.12+ (Node 24 recommended).

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # type-check + static build into dist/
npm run preview    # serve dist/
```

## Writing an article

```bash
npm run new -- "Understanding std::optional" --category "C++" --tags "optional,cpp17"
# or just: npm run new   (asks for title, category, tags)
```

That creates `src/content/posts/understanding-optional.md` with today's date. Edit it, then:

```bash
git add src/content/posts/understanding-optional.md
git commit -m "post: std::optional"
git push
```

The workflow rebuilds the site and the article appears on the home page, archive, its category and tag pages, search, RSS and the sitemap. Nothing else needs to change.

### Frontmatter

```yaml
---
title: "Understanding std::optional"        # required
description: "One or two sentences."        # required, used on cards, search and link previews
date: 2026-12-01                            # required, YYYY-MM-DD
updated: 2026-12-05                         # optional
order: 2                                    # optional, reading order among posts with the same date (1 first)
category: "C++"                             # required, one subject per article
tags: ["optional", "cpp17"]                 # optional
draft: false                                # true = visible in `npm run dev` only
featured: false                             # true = pinned as the big card on the home page
---
```

The file name becomes the URL: `understanding-optional.md` → `/posts/understanding-optional/`. Files starting with `_` are ignored. Tags are free-form and picked up automatically.

### Subjects (categories)

`category` must match a `name` in `SUBJECTS` in `src/site.config.ts`. Each subject has a URL slug, a short code shown as a badge, and a one-line description. To add a new subject, add one line:

```ts
{ name: 'Compilers', slug: 'compilers', code: 'COMP', description: 'Parsing, IRs, optimisation passes and code generation.' },
```

To hide a subject and all its posts from the site, add `hidden: true` to its line. To hide a single post, set `draft: true`. Both stay visible in `/admin`.

The order of `SUBJECTS` is the order on the home and subjects pages. Subjects with no articles yet are shown greyed out as "soon". A category used in an article but missing from `SUBJECTS` still works; it gets an automatic slug and is listed after the configured ones.

### Markdown features

````md
```cpp title="main.cpp" {3-4}
// title adds a file tab, {3-4} highlights lines
```

```bash
g++ -std=c++20 main.cpp   # bash/sh/shell blocks render as a terminal window
```

```shell
$ ./main                  # "shell" with a $ prompt for command + output
```

```diff lang="cpp"
- int* p = new int(5);
+ auto p = std::make_unique<int>(5);
```

> [!NOTE]
> Callouts: NOTE, TIP, IMPORTANT, WARNING, CAUTION. Text after the marker becomes a custom title.

```mermaid
flowchart LR
    A[Source] --> B[Diagram]
```
````

`mermaid` code blocks are drawn as diagrams ([syntax](https://mermaid.js.org/intro/)), in the editor preview too. They follow the light/dark theme, so avoid hard-coded `style … fill:` colours, which only suit one of them. A diagram with a mistake shows its source and the error instead.

Tables, footnotes and task lists (GitHub-flavoured Markdown) work too. Images go in `public/images/` and are referenced as `/images/name.png`.

## Deploying to GitHub Pages

1. Create a GitHub repo and push this folder to its `main` branch.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push (or run the workflow manually from the Actions tab).

The workflow reads the Pages URL automatically, so it works both for `username.github.io` (repo named `username.github.io`) and for project sites at `username.github.io/repo-name/`. A custom domain can be set in the same Pages settings screen.

Finally, update `repo` and `social` in `src/site.config.ts` so "Suggest an edit" and footer links point to your accounts.

## Customising

- **Colours**: tokens at the top of `src/styles/global.css` (`--accent`, `--bg`, ...) for light and dark.
- **Code theme**: `themes` in `ec.config.mjs` (any Shiki theme name).
- **Home page**: `src/pages/index.astro`.
- **Navigation**: `NAV` in `src/site.config.ts` (label, link and icon for the sidebar).
- **Profile picture**: replace `public/avatar.webp` (square image, about 400x400), or point `avatar` in `src/site.config.ts` at another file in `public/`.
- **Home page counts**: `homePostCount`, `homeRecentlyUpdated` and `homeTrendingTags` in `src/site.config.ts`.

## Writing in the browser

A built-in editor (toolbar, visual code-block highlighting, live preview) writes the Markdown files for you. Run `npm run dev` and open `/admin/`. Setup for editing on the live site, and everything else, is in [docs/ADMIN.md](docs/ADMIN.md).
