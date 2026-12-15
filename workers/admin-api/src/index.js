// Production backend for the browser editor. A Cloudflare Worker with no npm dependencies.
//
//   Browser (static site on GitHub Pages)  --Bearer session-->  this Worker  --GitHub token-->  GitHub API
//
// Security model
//  - Identity: "Sign in with GitHub" (OAuth). Only logins listed in ADMIN_USERS get a session.
//  - The OAuth access token is used once to read your login and is then discarded. It is never stored or returned.
//  - The browser only holds a signed, short-lived session token. It cannot be used against GitHub directly.
//  - Writes use GITHUB_TOKEN, a fine-grained token kept as a Worker secret, limited to one repository.
//  - The Worker can only touch src/content/posts/<slug>.md and public/uploads/<image>, nothing else in the repo.
//  - CORS only allows the origins in ALLOWED_ORIGINS; there are no cookies, so no CSRF surface.
import { assertSlug, validatePostText, readFrontmatter, summarize, HttpError, POSTS_DIR } from '../../../src/admin/shared/validate.mjs';
import { slugify } from '../../../src/admin/shared/slug.mjs';

const enc = new TextEncoder();
const UPLOADS_DIR = 'public/uploads';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = {
  '.png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8, '.jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  '.gif': (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  '.webp': (b) => String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
};

// ---------- small helpers
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (str) => Uint8Array.from(atob(str.replace(/\s/g, '')), (c) => c.charCodeAt(0));
const b64u = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

async function hmacKey(secret) { return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
async function sign(secret, payload) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return `${body}.${b64u(sig)}`;
}
async function verify(secret, token, typ) {
  const [body, sig] = String(token ?? '').split('.');
  if (!body || !sig) return null;
  let ok = false;
  try { ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(sig), enc.encode(body)); } catch { return null; }
  if (!ok) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return payload.typ === typ && payload.exp * 1000 > Date.now() ? payload : null;
  } catch { return null; }
}

function config(env) {
  for (const k of ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_TOKEN', 'SESSION_SECRET', 'ADMIN_USERS', 'REPO', 'ALLOWED_ORIGINS']) {
    if (!env[k]) throw new HttpError(500, `Worker is not configured (missing ${k}).`);
  }
  if (String(env.SESSION_SECRET).length < 24) throw new HttpError(500, 'SESSION_SECRET must be at least 24 characters.');
  return {
    admins: list(env.ADMIN_USERS).map((s) => s.toLowerCase()), origins: list(env.ALLOWED_ORIGINS).map((o) => o.replace(/\/+$/, '')),
    repo: env.REPO, branch: env.BRANCH || 'main', ttl: Number(env.SESSION_TTL_HOURS || 8) * 3600,
    api: env.GITHUB_API || 'https://api.github.com', oauth: env.GITHUB_OAUTH || 'https://github.com', workflow: env.DEPLOY_WORKFLOW || '',
    squashDrafts: String(env.SQUASH_DRAFTS ?? '').toLowerCase() === 'true',
  };
}

export function createHandler(fetchImpl = (...a) => fetch(...a)) {
  return async function handle(request, env) {
    const url = new URL(request.url);
    let cfg, origin = request.headers.get('origin');
    const headers = (extra = {}) => ({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
    const json = (status, body, extra) => new Response(JSON.stringify(body), { status, headers: headers({ 'content-type': 'application/json; charset=utf-8', ...extra }) });
    try {
      cfg = config(env);
      const cors = origin && cfg.origins.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
      const reply = (status, body) => json(status, body, cors);

      if (request.method === 'OPTIONS') {
        if (!cors['access-control-allow-origin']) return new Response(null, { status: 403, headers: headers() });
        return new Response(null, { status: 204, headers: headers({ ...cors, 'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' }) });
      }
      if (url.pathname === '/auth/login') return await login(url, cfg, env, headers);
      if (url.pathname === '/auth/callback') return await callback(url, cfg, env, fetchImpl, headers);
      if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'Not found.');

      // ---------- everything under /api needs an allowed origin and a valid session
      if (origin && !cors['access-control-allow-origin']) throw new HttpError(403, 'Origin not allowed.');
      const session = await verify(env.SESSION_SECRET, (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''), 'session');
      if (!session || !cfg.admins.includes(String(session.login).toLowerCase())) throw new HttpError(401, 'Not signed in.');
      return reply(200, await api(request, url, cfg, env, fetchImpl, session));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!(e instanceof HttpError)) console.error('[admin-api]', e);
      const cors = cfg && origin && cfg.origins.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
      return json(status, { error: e instanceof HttpError ? e.message : 'Internal error.', ...(e.sha ? { sha: e.sha } : {}) }, cors);
    }
  };
}

// ---------- OAuth
async function login(url, cfg, env, headers) {
  const back = url.searchParams.get('return') ?? '';
  let target; try { target = new URL(back); } catch { throw new HttpError(400, 'Missing return URL.'); }
  if (!cfg.origins.includes(target.origin)) throw new HttpError(400, 'Return URL is not an allowed origin.');
  const state = await sign(env.SESSION_SECRET, { typ: 'state', ret: target.href, n: b64u(crypto.getRandomValues(new Uint8Array(12))), exp: Math.floor(Date.now() / 1000) + 600 });
  const q = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: `${url.origin}/auth/callback`, scope: 'read:user', state, allow_signup: 'false' });
  return new Response(null, { status: 302, headers: headers({ location: `${cfg.oauth}/login/oauth/authorize?${q}` }) });
}

async function callback(url, cfg, env, fetchImpl, headers) {
  const state = await verify(env.SESSION_SECRET, url.searchParams.get('state'), 'state');
  const code = url.searchParams.get('code');
  if (!state || !code) throw new HttpError(400, 'Invalid or expired sign-in request. Start again from the admin page.');
  const tokRes = await fetchImpl(`${cfg.oauth}/login/oauth/access_token`, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/auth/callback` }) });
  const tok = await tokRes.json().catch(() => ({}));
  if (!tok.access_token) throw new HttpError(400, 'GitHub did not accept the sign-in code.');
  const userRes = await fetchImpl(`${cfg.api}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'dev-notes-admin' } });
  const user = await userRes.json().catch(() => ({}));
  // The user's token has done its job. Revoke it (best effort) so nothing long-lived exists anywhere.
  fetchImpl(`${cfg.api}/applications/${env.GITHUB_CLIENT_ID}/token`, { method: 'DELETE', headers: { authorization: 'Basic ' + btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`), accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'dev-notes-admin' }, body: JSON.stringify({ access_token: tok.access_token }) }).catch(() => {});
  if (!userRes.ok || typeof user.login !== 'string') throw new HttpError(502, 'Could not read your GitHub profile.');
  if (!cfg.admins.includes(user.login.toLowerCase())) throw new HttpError(403, `@${user.login} is not allowed to use this admin.`);
  const now = Math.floor(Date.now() / 1000);
  const session = await sign(env.SESSION_SECRET, { typ: 'session', login: user.login, iat: now, exp: now + cfg.ttl });
  return new Response(null, { status: 302, headers: headers({ location: `${state.ret}#token=${session}` }) });   // fragment: never sent to any server or logged
}

// ---------- GitHub
async function gh(cfg, env, fetchImpl, method, path, body) {
  const res = await fetchImpl(`${cfg.api}${path}`, { method, headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'dev-notes-admin', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, data };
}
const fail = (r, what) => { throw new HttpError(r.status === 404 ? 404 : r.status === 409 || r.status === 422 ? 409 : 502, r.status === 404 ? 'Not found.' : r.status === 409 || r.status === 422 ? 'The file changed on GitHub since you opened it.' : `GitHub refused ${what} (${r.status}).`); };
const path = (...p) => p.map((s) => s.split('/').map(encodeURIComponent).join('/')).join('/');
const oneLine = (s, fallback) => String(s ?? fallback).replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || fallback;

// ---------- draft squashing
const HEAD_QUERY = `query($o:String!,$n:String!,$ref:String!,$file:String!){repository(owner:$o,name:$n){id ref(qualifiedName:$ref){target{... on Commit{
  oid message changedFilesIfAvailable tree{oid} file(path:$file){oid object{... on Blob{text}}} parents(first:2){nodes{oid file(path:$file){oid}}}}}}}}`;
const UPDATE_REF = 'mutation($repo:ID!,$name:GitRefname!,$before:GitObjectID!,$after:GitObjectID!){updateRefs(input:{repositoryId:$repo,refUpdates:[{name:$name,beforeOid:$before,afterOid:$after,force:true}]}){clientMutationId}}';

/**
 * Saving a draft again replaces its previous commit instead of adding another one. This rewrites the branch tip, so it
 * only happens when the newest commit was made by this editor and this user, changed this post and nothing else, and
 * left it a draft. The branch moves only if its tip is still that commit, so a newer push is never lost.
 * Returns null whenever any of that does not hold; the caller then makes an ordinary commit.
 */
async function amendDraft(cfg, env, fetchImpl, { file, raw, sha, message, title, trailer }) {
  const [owner, name] = cfg.repo.split('/'), ref = `refs/heads/${cfg.branch}`;
  const q = await gh(cfg, env, fetchImpl, 'POST', '/graphql', { query: HEAD_QUERY, variables: { o: owner, n: name, ref, file } });
  const repository = q.data?.data?.repository, head = repository?.ref?.target, parents = head?.parents?.nodes ?? [], parent = parents[0];
  if (q.status !== 200 || q.data?.errors || !head || parents.length !== 1) return null;
  if (!head.message.trimEnd().endsWith(trailer.trim()) || head.changedFilesIfAvailable !== 1) return null;
  if (head.file?.oid !== sha || parent.file?.oid === sha) return null;
  if (readFrontmatter(head.file.object?.text ?? '')?.draft !== true) return null;

  const git = (kind, body) => gh(cfg, env, fetchImpl, 'POST', `/repos/${cfg.repo}/git/${kind}`, body);
  const blob = await git('blobs', { content: raw, encoding: 'utf-8' });
  if (blob.status !== 201 || blob.data.sha === parent.file?.oid) return null;   // back to the older text: nothing would be left to commit
  const tree = await git('trees', { base_tree: head.tree.oid, tree: [{ path: file, mode: '100644', type: 'blob', sha: blob.data.sha }] });
  if (tree.status !== 201) return null;
  const text = head.message.startsWith('post: ') ? `post: ${oneLine(title, 'draft')}${trailer}` : message;   // still the commit that adds the post
  const commit = await git('commits', { message: text, tree: tree.data.sha, parents: [parent.oid] });
  if (commit.status !== 201) return null;
  const moved = await gh(cfg, env, fetchImpl, 'POST', '/graphql', { query: UPDATE_REF, variables: { repo: repository.id, name: ref, before: head.oid, after: commit.data.sha } });
  if (moved.status !== 200 || moved.data?.errors || !moved.data?.data?.updateRefs) return null;
  return { sha: blob.data.sha, commit: commit.data.html_url ?? null };
}

async function readBody(request, limit) {
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > limit) throw new HttpError(413, 'Request body is too large.');
  return buf;
}

async function api(request, url, cfg, env, fetchImpl, session) {
  const route = url.pathname.slice('/api/'.length).split('/').filter(Boolean), method = request.method;
  const repo = (p) => `/repos/${cfg.repo}/contents/${p}`;
  const trailer = `\n\nVia the dev-notes admin editor (@${session.login}).`;

  if (route[0] === 'posts' && route.length === 1 && method === 'GET') {
    const [owner, name] = cfg.repo.split('/');
    const r = await gh(cfg, env, fetchImpl, 'POST', '/graphql', { query: 'query($o:String!,$n:String!,$e:String!){repository(owner:$o,name:$n){object(expression:$e){... on Tree{entries{name oid object{... on Blob{text}}}}}}}', variables: { o: owner, n: name, e: `${cfg.branch}:${POSTS_DIR}` } });
    if (r.status !== 200 || r.data?.errors) fail(r, 'the post list');
    const entries = r.data?.data?.repository?.object?.entries ?? [];
    const posts = entries.filter((e) => e.name.endsWith('.md') && !e.name.startsWith('_') && typeof e.object?.text === 'string').map((e) => summarize(e.name.slice(0, -3), e.object.text, { sha: e.oid }));
    return { posts: posts.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug)) };
  }

  if (route[0] === 'posts' && route.length === 2) {
    const slug = assertSlug(route[1]), file = `${POSTS_DIR}/${slug}.md`;
    if (method === 'GET') {
      const r = await gh(cfg, env, fetchImpl, 'GET', `${repo(path(file))}?ref=${encodeURIComponent(cfg.branch)}`);
      if (r.status !== 200 || r.data?.type !== 'file') fail(r, 'the post');
      return { slug, raw: new TextDecoder().decode(unb64(r.data.content)), sha: r.data.sha };
    }
    if (method === 'PUT') {
      const body = JSON.parse(new TextDecoder().decode(await readBody(request, 1_100_000)) || '{}');
      const fm = validatePostText(body.raw);
      if (body.create !== true && !body.sha) throw new HttpError(400, 'Updating needs the current sha.');
      const message = oneLine(body.message, `${body.create ? 'post' : 'edit'}: ${fm.title}`) + trailer;
      if (cfg.squashDrafts && body.create !== true) {
        const amended = await amendDraft(cfg, env, fetchImpl, { file, raw: body.raw, sha: body.sha, message, title: fm.title, trailer });
        if (amended) return { slug, ...amended, created: false, squashed: true, deploy: await deploy(cfg, env, fetchImpl) };
      }
      const r = await gh(cfg, env, fetchImpl, 'PUT', repo(path(file)), { message, content: b64(enc.encode(body.raw)), branch: cfg.branch, ...(body.create === true ? {} : { sha: body.sha }) });
      if (body.create !== true && (r.status === 409 || r.status === 422)) {   // tell the editor the current version, so it can offer to overwrite
        const cur = await gh(cfg, env, fetchImpl, 'GET', `${repo(path(file))}?ref=${encodeURIComponent(cfg.branch)}`);
        if (cur.status === 200 && cur.data.sha !== body.sha) throw Object.assign(new HttpError(409, 'The file changed on GitHub since you opened it.'), { sha: cur.data.sha });
      }
      if (r.status !== 200 && r.status !== 201) fail(r, 'the save');
      return { slug, sha: r.data.content.sha, created: r.status === 201, commit: r.data.commit?.html_url ?? null, deploy: await deploy(cfg, env, fetchImpl) };
    }
    if (method === 'DELETE') {
      let sha = url.searchParams.get('sha');
      if (!sha) { const cur = await gh(cfg, env, fetchImpl, 'GET', `${repo(path(file))}?ref=${encodeURIComponent(cfg.branch)}`); if (cur.status !== 200) fail(cur, 'the post'); sha = cur.data.sha; }
      const r = await gh(cfg, env, fetchImpl, 'DELETE', repo(path(file)), { message: `delete: ${slug}${trailer}`, sha, branch: cfg.branch });
      if (r.status !== 200) fail(r, 'the delete');
      return { ok: true, commit: r.data.commit?.html_url ?? null, deploy: await deploy(cfg, env, fetchImpl) };
    }
  }

  if (route[0] === 'images' && route.length === 1 && method === 'POST') {
    const name = url.searchParams.get('name') ?? '', ext = (/\.[A-Za-z0-9]+$/.exec(name)?.[0] ?? '').toLowerCase(), check = IMAGE_TYPES[ext];
    if (!check) throw new HttpError(400, 'Only png, jpg, gif and webp images are allowed.');
    const data = await readBody(request, MAX_IMAGE_BYTES);
    if (!data.length || !check(data)) throw new HttpError(400, 'File content does not match its extension.');
    const stem = slugify(name.slice(0, -ext.length)) || 'image', e = ext === '.jpeg' ? '.jpg' : ext;
    for (let i = 1; i < 30; i++) {
      const file = `${UPLOADS_DIR}/${i === 1 ? stem : `${stem}-${i}`}${e}`;
      const r = await gh(cfg, env, fetchImpl, 'PUT', repo(path(file)), { message: `upload: ${file.split('/').pop()}${trailer}`, content: b64(data), branch: cfg.branch });
      if (r.status === 201) return { url: `/uploads/${file.split('/').pop()}`, bytes: data.length };
      if (r.status !== 422 && r.status !== 409) fail(r, 'the upload');   // exists already -> try the next name
    }
    throw new HttpError(409, 'Could not find a free file name.');
  }
  throw new HttpError(404, 'Unknown admin API route.');
}

async function deploy(cfg, env, fetchImpl) {
  if (!cfg.workflow) return 'push';   // committing to the branch already triggers the push-based deploy workflow
  const r = await gh(cfg, env, fetchImpl, 'POST', `/repos/${cfg.repo}/actions/workflows/${encodeURIComponent(cfg.workflow)}/dispatches`, { ref: cfg.branch });
  return r.status === 204 ? 'dispatched' : 'dispatch-failed';
}

const handler = createHandler();
export default { fetch: (request, env) => handler(request, env) };
