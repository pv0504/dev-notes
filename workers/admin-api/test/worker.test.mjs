import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../src/index.js';
import { gitBlobSha } from '../../../src/admin/shared/sha.mjs';

const POST = (t) => `---\ntitle: "${t}"\ndescription: "d"\ndate: 2026-12-01\ncategory: "C++"\ntags: ["a"]\n---\n\nBody.\n`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const ENV = { GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'SECRET-CLIENT', GITHUB_TOKEN: 'ghp_SECRETPAT', SESSION_SECRET: 's'.repeat(40), ADMIN_USERS: 'Alice', REPO: 'o/r', ALLOWED_ORIGINS: 'https://site.test',
  GITHUB_API: 'https://api.test', GITHUB_OAUTH: 'https://github.test', DEPLOY_WORKFLOW: 'deploy.yml' };
const ORIGIN = 'https://site.test';

function mockGitHub() {
  const files = new Map([['src/content/posts/alpha.md', Buffer.from(POST('Alpha'))]]), writes = [], dispatches = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), m = init.method ?? 'GET', body = init.body ? JSON.parse(init.body) : null, j = (s, d) => new Response(d === undefined ? null : JSON.stringify(d), { status: s });
    if (u.pathname === '/login/oauth/access_token') return j(200, { access_token: 'tok-' + (body.code === 'code-alice' ? 'alice' : 'mallory') });
    if (u.pathname === '/user') return j(200, { login: init.headers.authorization.endsWith('alice') ? 'alice' : 'mallory' });
    if (u.pathname.startsWith('/applications/')) return j(204);
    if (init.headers?.authorization !== 'Bearer ghp_SECRETPAT' && !u.pathname.startsWith('/user')) return j(401, { message: 'bad credentials' });
    if (u.pathname === '/graphql') return j(200, { data: { repository: { object: { entries: [...files].filter(([p]) => p.startsWith('src/content/posts/')).map(([p, b]) => ({ name: p.split('/').pop(), oid: gitBlobSha(b), object: { text: b.toString() } })) } } } });
    if (u.pathname.includes('/actions/workflows/')) { dispatches.push(u.pathname); return j(204); }
    const p = decodeURIComponent(u.pathname.replace('/repos/o/r/contents/', '')), cur = files.get(p);
    if (m === 'GET') return cur ? j(200, { type: 'file', sha: gitBlobSha(cur), content: cur.toString('base64').replace(/(.{60})/g, '$1\n') }) : j(404, {});
    if (m === 'PUT') {
      if (cur && !body.sha) return j(422, {}); if (cur && body.sha !== gitBlobSha(cur)) return j(409, {}); if (!cur && body.sha) return j(422, {});
      const data = Buffer.from(body.content, 'base64'); files.set(p, data); writes.push(p); return j(cur ? 200 : 201, { content: { sha: gitBlobSha(data) }, commit: { html_url: 'https://c.test/1', message: body.message } });
    }
    if (m === 'DELETE') { if (!cur || body.sha !== gitBlobSha(cur)) return j(409, {}); files.delete(p); writes.push(p); return j(200, { commit: { html_url: 'https://c.test/2' } }); }
    return j(404, {});
  };
  return { files, writes, dispatches, fetchImpl };
}
const setup = (env = ENV) => { const gh = mockGitHub(), handle = createHandler(gh.fetchImpl); return { gh, call: (path, init = {}) => handle(new Request('https://worker.test' + path, init), env) }; };
async function signIn(call, who = 'alice') {
  const login = await call(`/auth/login?return=${encodeURIComponent(ORIGIN + '/admin/')}`);
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  return call(`/auth/callback?code=code-${who}&state=${encodeURIComponent(state)}`);
}
const token = async (call, who) => new URL((await signIn(call, who)).headers.get('location').replace('#', '?')).searchParams.get('token');
const authed = (t, extra = {}) => ({ ...extra, headers: { authorization: `Bearer ${t}`, origin: ORIGIN, 'content-type': 'application/json', ...extra.headers } });

test('login: redirects to GitHub for allowed return origins only', async () => {
  const { call } = setup();
  const r = await call(`/auth/login?return=${encodeURIComponent(ORIGIN + '/admin/')}`);
  const loc = new URL(r.headers.get('location'));
  assert.equal(r.status, 302); assert.equal(loc.origin, 'https://github.test'); assert.equal(loc.searchParams.get('client_id'), 'cid'); assert.equal(loc.searchParams.get('redirect_uri'), 'https://worker.test/auth/callback');
  for (const bad of ['https://evil.test/admin/', 'javascript:alert(1)', '', 'https://site.test.evil.test/']) assert.equal((await call(`/auth/login?return=${encodeURIComponent(bad)}`)).status, 400, bad);
});

test('callback: only allow-listed GitHub users get a session, and no GitHub credential leaks', async () => {
  const { call } = setup();
  const ok = await signIn(call, 'alice'); const loc = ok.headers.get('location');
  assert.equal(ok.status, 302); assert.match(loc, /^https:\/\/site\.test\/admin\/#token=[\w.-]+$/);
  for (const secret of ['tok-alice', 'ghp_SECRETPAT', 'SECRET-CLIENT']) assert.ok(!loc.includes(secret), secret);
  assert.equal((await signIn(call, 'mallory')).status, 403);
  assert.equal((await call('/auth/callback?code=code-alice&state=forged.state')).status, 400);
  assert.equal((await call('/auth/callback?code=x')).status, 400);
});

test('API needs a valid, unexpired session from an allowed origin', async () => {
  const { call } = setup(); const t = await token(call);
  assert.equal((await call('/api/posts', { headers: { origin: ORIGIN } })).status, 401);
  assert.equal((await call('/api/posts', authed(t + 'x'))).status, 401);
  const forgedPayload = btoa(JSON.stringify({ typ: 'session', login: 'mallory', exp: 9999999999 })).replace(/=+$/, '');
  assert.equal((await call('/api/posts', authed(`${forgedPayload}.${t.split('.')[1]}`))).status, 401);   // valid-looking payload, wrong signature
  assert.equal((await call('/api/posts', authed(t, { headers: { origin: 'https://evil.test' } }))).status, 403);
  assert.equal((await call('/api/posts', authed(t))).status, 200);
  const expired = setup({ ...ENV, SESSION_TTL_HOURS: '0' }); assert.equal((await expired.call('/api/posts', authed(await token(expired.call)))).status, 401);
});

test('CORS: preflight only for allowed origins', async () => {
  const { call } = setup();
  const ok = await call('/api/posts', { method: 'OPTIONS', headers: { origin: ORIGIN } });
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN); assert.match(ok.headers.get('access-control-allow-headers'), /authorization/);
  assert.equal((await call('/api/posts', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } })).status, 403);
});

test('posts: list, read, create, conflict, update, delete, deploy dispatch', async () => {
  const { call, gh } = setup(); const t = await token(call), put = (slug, body) => call(`/api/posts/${slug}`, authed(t, { method: 'PUT', body: JSON.stringify(body) }));
  const list = await (await call('/api/posts', authed(t))).json(); assert.deepEqual(list.posts.map((p) => p.slug), ['alpha']); assert.equal(list.posts[0].sha, gitBlobSha(Buffer.from(POST('Alpha'))));
  const got = await (await call('/api/posts/alpha', authed(t))).json(); assert.equal(got.raw, POST('Alpha'));
  const created = await put('beta', { raw: POST('Beta'), create: true, message: 'post: Beta\nsneaky second line' });
  assert.equal(created.status, 200); const c = await created.json(); assert.equal(c.created, true); assert.equal(c.deploy, 'dispatched'); assert.equal(gh.files.get('src/content/posts/beta.md').toString(), POST('Beta'));
  assert.equal((await put('beta', { raw: POST('Again'), create: true })).status, 409);
  const stale = await put('beta', { raw: POST('Beta 2'), sha: 'stale' }); assert.equal(stale.status, 409); assert.equal((await stale.json()).sha, c.sha);   // the editor needs it to offer an overwrite
  assert.equal((await put('beta', { raw: POST('Beta 2') })).status, 400);
  assert.equal((await put('beta', { raw: POST('Beta 2'), sha: c.sha })).status, 200);
  assert.equal((await call(`/api/posts/beta`, authed(t, { method: 'DELETE' }))).status, 200); assert.ok(!gh.files.has('src/content/posts/beta.md'));
  assert.ok(gh.dispatches.length >= 2);
});

test('input is validated and the Worker can only write posts and uploads', async () => {
  const { call, gh } = setup(); const t = await token(call), put = (slug, body) => call(`/api/posts/${slug}`, authed(t, { method: 'PUT', body: JSON.stringify(body) }));
  for (const slug of ['..%2F..%2F.github%2Fworkflows%2Fdeploy', 'A', 'a%2Fb', '.hidden', 'x'.repeat(101)]) assert.equal((await put(slug, { raw: POST('x'), create: true })).status, 400, slug);
  assert.equal((await put('bad', { raw: 'no frontmatter', create: true })).status, 400);
  assert.equal((await put('huge', { raw: POST('H') + 'x'.repeat(1_200_000), create: true })).status, 413);
  const img = (name, data) => call(`/api/images?name=${encodeURIComponent(name)}`, authed(t, { method: 'POST', body: data, headers: { 'content-type': 'application/octet-stream' } }));
  const a = await img('My Pic.PNG', PNG); assert.equal((await a.json()).url, '/uploads/my-pic.png');
  assert.equal((await (await img('My Pic.png', PNG)).json()).url, '/uploads/my-pic-2.png');
  assert.equal((await img('x.svg', new TextEncoder().encode('<svg onload=1>'))).status, 400); assert.equal((await img('f.png', new TextEncoder().encode('<?php'))).status, 400);
  await put('ok-post', { raw: POST('Ok'), create: true });
  assert.ok(gh.writes.length >= 3 && gh.writes.every((p) => /^(src\/content\/posts\/[a-z0-9-]+\.md|public\/uploads\/[a-z0-9.-]+)$/.test(p)), gh.writes.join());
});

test('no response ever contains a secret; a misconfigured Worker fails closed', async () => {
  const { call } = setup(); const t = await token(call); let all = '';
  for (const [p, init] of [['/api/posts', authed(t)], ['/api/posts/alpha', authed(t)], ['/api/posts/none', authed(t)], ['/api/nope', authed(t)], ['/api/posts', {}], ['/auth/callback?code=x', {}]]) { const r = await call(p, init); all += await r.text() + JSON.stringify([...r.headers]); }
  for (const secret of ['ghp_SECRETPAT', 'SECRET-CLIENT', ENV.SESSION_SECRET]) assert.ok(!all.includes(secret), secret);
  const broken = setup({ ...ENV, GITHUB_TOKEN: '' }); assert.equal((await broken.call('/api/posts', {})).status, 500);
  assert.equal((await setup({ ...ENV, SESSION_SECRET: 'short' }).call('/api/posts', {})).status, 500);
});
