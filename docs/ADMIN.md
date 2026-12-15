# Browser editor (/admin)

A writing tool built into this site. You write in the browser; it generates the Markdown file in `src/content/posts/`.
Nothing about the public blog changes: posts are still plain Markdown files read by the Astro content collection.

## Use it locally (no setup)

```bash
npm run dev
```

Open <http://localhost:4321/admin/>.

| Page | What it does |
| --- | --- |
| `/admin/` | Dashboard: counts, recent posts, drafts |
| `/admin/posts/` | All posts. Search, filter by status or subject, publish / unpublish, delete |
| `/admin/posts/new/` | New post. The slug is generated from the title |
| `/admin/posts/edit/?slug=my-post` | Edit an existing post |

Saving writes `src/content/posts/<slug>.md` immediately, and the dev server shows the page. **Delete** moves the file to `.trash/posts/` (git-ignored), so nothing is lost by accident.

### The editor

* **Toolbar**: headings, bold, italic, underline, inline code, links, lists, quotes, tables, images (upload, paste or drag in), LaTeX equations, strikethrough, task lists, undo / redo. **More** has highlighted text, keyboard keys, superscript, subscript, footnotes and divider lines.
* **Component menu**: Note, Tip, Important, Warning, Caution, Example, Observation, Complexity analysis (time and space fields) and Collapsible sections.
* **Code block** (`{ } Code block`, or Ctrl/Cmd+Alt+C): pick a language and filename, paste code, then click the square next to a line to highlight it (blue), or mark it added (green) or removed (red). Type a note next to any line to show it as an inline annotation. Add "highlight this text" rules. A live preview uses the real site renderer. Put the cursor inside an existing code block and press the same button to edit it again.
* **Live preview** is built with the same plugins and Expressive Code settings as the published site. A test renders every existing post through it and compares the HTML with what Astro built (see `src/admin/tests/render-equivalence.test.mjs`).
* **Details** panel: slug, subject, date, updated date, description, tags, status (Draft / Published), featured.
* Shortcuts: Ctrl/Cmd+S save, B / I / U, E (code), K (link), Alt+C (code block), Alt+M (equation), Alt+1..4 (headings), `\` (cycle Write / Split / Preview). Press `?` in the toolbar for the full list.
* Your unsaved text is kept in the browser and offered back if you close the tab by mistake.

Saving an existing post **only rewrites the lines you changed** (frontmatter is patched in place; the body is saved as you typed it). Opening and saving a post without edits produces a byte-identical file.

### Markdown the editor writes

Everything is ordinary Markdown, so you can still edit files by hand.

````md
> [!TIP] Optional title
> Callouts: NOTE, TIP, IMPORTANT, WARNING, EXAMPLE, OBSERVATION, COMPLEXITY, DETAILS

> [!NOTE]- Collapsible, closed by default      (use "+" for open by default)
> Hidden until opened.

Inline math is written with double dollars: $$x^2$$   (so prices like $5 are never read as math)

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$

```cpp title="euler_tour.hpp" mark={18,22} note="18|Entering a node" note="22|Leaving a node"
```
````

Other code options: `ins={3}` and `del={4}` (diff colours), `"text"` (highlight text), `showLineNumbers`.

## Publish from the live site (optional)

A static site cannot write to its own repository. For editing on the deployed site, a tiny Cloudflare Worker (`workers/admin-api/`, no dependencies) signs you in with GitHub and commits to the repository. Pushing to `main` triggers your existing deploy workflow, so a post goes live a minute or two after you press Save.

```
browser (GitHub Pages)  --session token-->  Worker  --GitHub token (secret)-->  GitHub  -->  deploy workflow
```

What it guarantees:

* Only GitHub logins in `ADMIN_USERS` can sign in. Everyone else gets 403.
* The browser only holds a signed session token, kept in `localStorage` for `SESSION_TTL_HOURS` (30 days). Use **Sign out** on a shared computer; to sign out every browser, change the `SESSION_SECRET` secret. The GitHub token that writes to your repo lives only in the Worker's secrets.
* The Worker can only create, update or delete `src/content/posts/<slug>.md` and add images under `public/uploads/`.
* Cross-origin access is limited to `ALLOWED_ORIGINS`. There are no cookies.
* Updates require the file's current version, so you cannot silently overwrite a newer edit (you are asked first).

### One-time setup

1. **Create a GitHub OAuth App** (GitHub, Settings, Developer settings, OAuth Apps, New).
   Homepage URL: your site. Authorization callback URL: `https://<your-worker>.workers.dev/auth/callback`.
   Note the Client ID and generate a Client secret.
2. **Create a fine-grained token** (Settings, Developer settings, Personal access tokens, Fine-grained): *only this repository*, permission **Contents: Read and write**. (A commit made with a personal token triggers your `on: push` workflow; one made with the default Actions token would not.)
3. **Edit `workers/admin-api/wrangler.toml`**: `REPO`, `BRANCH`, `ADMIN_USERS`, `ALLOWED_ORIGINS` (for example `https://pv0504.github.io`).
4. **Deploy the Worker**:
   ```bash
   cd workers/admin-api
   npx wrangler login
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put SESSION_SECRET      # e.g. the output of: openssl rand -base64 48
   npx wrangler deploy
   ```
5. **Tell the site where the Worker is**: in the repository, Settings, Secrets and variables, Actions, *Variables*, add `ADMIN_API_URL` = `https://<your-worker>.workers.dev`. Push once. The deployed site now has `/admin/` (not linked from the public pages, not in the sitemap, `noindex`).

To turn it off, delete the `ADMIN_API_URL` variable. The next deploy contains no admin code.

### Good to know

* Hosted editing needs a deploy to show the result, so use `npm run dev` when you want instant feedback.
* Drafts (`draft: true`) are committed too but are excluded from the production build.
* With `SQUASH_DRAFTS = "true"` in `wrangler.toml`, saving a draft again replaces its previous commit, so a draft (and then publishing it) is one commit. This only happens while that draft is the newest commit on the branch; after any other commit, the next save starts a new one. Edits to published posts always get their own commit.
  It rewrites the tip of `BRANCH`, so the branch must allow force pushes, and local clones should update with `git pull --rebase`. Set it to `"false"` to keep every save.
* If two people (or you in two places) edit the same post, the second save is stopped with a "changed elsewhere" prompt.
* Images are committed to `public/uploads/`. Keep them reasonably small.

## Tests

```bash
npm run test:admin     # frontmatter, code-fence syntax, dev API security, preview-equals-published, Worker
npm run build && npm run test:admin   # build first so the preview-equals-published test can compare against dist/
```
