import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDevApi } from '../dev-api.mjs';
import { gitBlobSha } from '../shared/sha.mjs';

const TOKEN = 'test-token-123';
const POST = (title, extra = '') => `---\ntitle: "${title}"\ndescription: "d"\ndate: 2026-12-01\ncategory: "C++"\ntags: ["a"]\n${extra}---\n\nBody of ${title}.\n`;
let root, server, base;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'admin-api-'));
  mkdirSync(join(root, 'src/content/posts'), { recursive: true });
  writeFileSync(join(root, 'src/content/posts/alpha.md'), POST('Alpha'));
  writeFileSync(join(root, 'src/content/posts/beta.md'), POST('Beta', 'draft: true\n').replace('2026-12-01', '2026-12-03'));
  writeFileSync(join(root, 'src/content/posts/_ignored.md'), POST('Ignored'));
  const api = createDevApi({ root, token: TOKEN });
  server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 404; res.end('not mine'); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = server.address().port;
});
after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });

function call(method, path, { body, token = TOKEN, headers = {}, raw } = {}) {
  return new Promise((resolve, reject) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const h = { ...(token === null ? {} : { 'x-admin-token': token }), ...(data !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...headers };
    const req = http.request({ host: '127.0.0.1', port: base, method, path, headers: h }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString(); let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json, text }); });
    });
    req.on('error', reject); if (data !== undefined) req.write(data); req.end();
  });
}
const P = '/__admin/api/posts';

test('requests outside the admin prefix are left to the dev server', async () => assert.equal((await call('GET', '/other', { token: null })).status, 404));

test('token is required', async () => {
  assert.equal((await call('GET', `${P}`, { token: null })).status, 401);
  assert.equal((await call('GET', `${P}`, { token: 'nope' })).status, 401);
  assert.equal((await call('GET', `${P}`, { token: TOKEN + 'x' })).status, 401);
  assert.equal((await call('GET', '/__admin/api/ping')).status, 200);
});

test('only answers to localhost hosts (DNS rebinding)', async () => {
  for (const host of ['evil.example.com', 'localhost.evil.com', '127.0.0.1.evil.com', '192.168.1.5:4321']) {
    const r = await call('GET', P, { headers: { host } }); assert.equal(r.status, 403, host);
  }
  for (const host of ['localhost:4321', '127.0.0.1:1', '[::1]:4321', 'localhost']) assert.equal((await call('GET', P, { headers: { host } })).status, 200, host);
});

test('cross-origin writes are refused even with the token', async () => {
  const body = { raw: POST('Evil'), create: true };
  for (const headers of [{ origin: 'http://evil.example.com' }, { 'sec-fetch-site': 'cross-site' }, { origin: 'null' }]) {
    const r = await call('PUT', `${P}/evil`, { body, headers }); assert.equal(r.status, 403, JSON.stringify(headers));
  }
  assert.equal((await call('DELETE', `${P}/alpha`, { headers: { origin: 'http://evil.example.com' } })).status, 403);
  assert.ok(!existsSync(join(root, 'src/content/posts/evil.md')) && existsSync(join(root, 'src/content/posts/alpha.md')));
  assert.equal((await call('PUT', `${P}/same-origin`, { body, headers: { origin: `http://127.0.0.1:${base}`, 'sec-fetch-site': 'same-origin' } })).status, 200);
});

test('writes must be JSON', async () => assert.equal((await call('PUT', `${P}/x`, { raw: 'raw=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415));

test('lists posts (newest first, no hidden files) with summaries and shas', async () => {
  const r = await call('GET', P); assert.equal(r.status, 200);
  const slugs = r.json.posts.map((p) => p.slug).filter((s) => ['alpha', 'beta', '_ignored'].includes(s));
  assert.deepEqual(slugs, ['beta', 'alpha']);
  const beta = r.json.posts.find((p) => p.slug === 'beta');
  assert.deepEqual({ title: beta.title, draft: beta.draft, category: beta.category, tags: beta.tags, date: beta.date }, { title: 'Beta', draft: true, category: 'C++', tags: ['a'], date: '2026-12-03' });
  assert.equal(beta.sha, gitBlobSha(readFileSync(join(root, 'src/content/posts/beta.md'))));
});

test('reads a post; unknown slug is 404', async () => {
  const r = await call('GET', `${P}/alpha`); assert.equal(r.json.raw, POST('Alpha')); assert.equal(r.json.sha, gitBlobSha(POST('Alpha')));
  assert.equal((await call('GET', `${P}/missing`)).status, 404);
});

test('path traversal and odd slugs are rejected', async () => {
  for (const bad of ['..%2F..%2Fetc%2Fpasswd', '%2e%2e', 'a%2Fb', 'a%00b', 'Alpha', '.hidden', 'alpha.md', 'a%5Cb', 'x'.repeat(101)]) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const r = await call(method, `${P}/${bad}`, method === 'PUT' ? { body: { raw: POST('x'), create: true } } : {});
      assert.ok([400, 404].includes(r.status), `${method} ${bad} -> ${r.status}`); assert.notEqual(r.status, 200);
    }
  }
  assert.equal(readdirSync(join(root, 'src/content/posts')).some((f) => /etc|passwd|\.\./.test(f)), false);
});

test('create: succeeds once, then 409; invalid posts are refused', async () => {
  const ok = await call('PUT', `${P}/gamma`, { body: { raw: POST('Gamma'), create: true } });
  assert.equal(ok.status, 200); assert.equal(ok.json.created, true);
  assert.equal(readFileSync(join(root, 'src/content/posts/gamma.md'), 'utf8'), POST('Gamma'));
  assert.equal((await call('PUT', `${P}/gamma`, { body: { raw: POST('Again'), create: true } })).status, 409);
  for (const raw of ['no frontmatter', '---\ntitle: "x"\n---\n', 123, undefined]) assert.equal((await call('PUT', `${P}/bad`, { body: { raw, create: true } })).status, 400);
  assert.equal((await call('PUT', `${P}/huge`, { body: { raw: POST('H') + 'x'.repeat(1_100_000), create: true } })).status, 413);
  assert.ok(!existsSync(join(root, 'src/content/posts/bad.md')) && !existsSync(join(root, 'src/content/posts/huge.md')));
});

test('update needs the current sha (lost-update protection) and leaves no temp files', async () => {
  const cur = (await call('GET', `${P}/gamma`)).json;
  const stale = await call('PUT', `${P}/gamma`, { body: { raw: POST('Gamma v2'), sha: 'deadbeef' } });
  assert.equal(stale.status, 409); assert.equal(stale.json.sha, cur.sha);
  assert.equal((await call('PUT', `${P}/gamma`, { body: { raw: POST('Gamma v2') } })).status, 409);
  const good = await call('PUT', `${P}/gamma`, { body: { raw: POST('Gamma v2'), sha: cur.sha } });
  assert.equal(good.status, 200); assert.equal(good.json.created, false); assert.equal(good.json.sha, gitBlobSha(POST('Gamma v2')));
  assert.equal(readFileSync(join(root, 'src/content/posts/gamma.md'), 'utf8'), POST('Gamma v2'));
  assert.equal((await call('PUT', `${P}/nothere`, { body: { raw: POST('N'), sha: 'x' } })).status, 404);
  assert.deepEqual(readdirSync(join(root, 'src/content/posts')).filter((f) => f.includes('.tmp')), []);
});

test('delete moves the file to .trash instead of destroying it', async () => {
  await call('PUT', `${P}/doomed`, { body: { raw: POST('Doomed'), create: true } });
  assert.equal((await call('DELETE', `${P}/doomed?sha=wrong`)).status, 409);
  const r = await call('DELETE', `${P}/doomed`); assert.equal(r.status, 200);
  assert.ok(!existsSync(join(root, 'src/content/posts/doomed.md')));
  const trashed = readdirSync(join(root, '.trash/posts')).filter((f) => f.startsWith('doomed-'));
  assert.equal(trashed.length, 1); assert.equal(readFileSync(join(root, '.trash/posts', trashed[0]), 'utf8'), POST('Doomed'));
  assert.equal((await call('DELETE', `${P}/doomed`)).status, 404);
});

test('symlinks are never followed', async () => {
  writeFileSync(join(root, 'secret.txt'), 'secret');
  symlinkSync(join(root, 'secret.txt'), join(root, 'src/content/posts/linked.md'));
  assert.equal((await call('GET', `${P}/linked`)).status, 400);
  assert.equal((await call('PUT', `${P}/linked`, { body: { raw: POST('x'), sha: 'x' } })).status, 400);
  assert.equal((await call('DELETE', `${P}/linked`)).status, 400);
  assert.equal(readFileSync(join(root, 'secret.txt'), 'utf8'), 'secret');
  rmSync(join(root, 'src/content/posts/linked.md'));
});

test('image upload: validates type and content, sanitises names, never overwrites', async () => {
  const up = (name, raw) => call('POST', `/__admin/api/images?name=${encodeURIComponent(name)}`, { raw, headers: { 'content-type': 'application/octet-stream' } });
  const a = await up('My Diagram (final).PNG', PNG); assert.equal(a.status, 200); assert.equal(a.json.url, '/uploads/my-diagram-final.png');
  const b = await up('My Diagram (final).png', PNG); assert.equal(b.json.url, '/uploads/my-diagram-final-2.png');
  assert.ok(readFileSync(join(root, 'public/uploads/my-diagram-final.png')).equals(PNG));
  assert.equal((await up('x.svg', Buffer.from('<svg onload=alert(1)>'))).status, 400);
  assert.equal((await up('x.php', PNG)).status, 400);
  assert.equal((await up('fake.png', Buffer.from('<?php echo 1;'))).status, 400);
  assert.equal((await up('../../evil.png', PNG)).json.url, '/uploads/evil.png');
  assert.equal((await up('big.png', Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)]))).status, 413);
});

test('unknown routes', async () => { assert.equal((await call('GET', '/__admin/api/nope')).status, 404); assert.equal((await call('PATCH', `${P}/alpha`)).status, 404); });
