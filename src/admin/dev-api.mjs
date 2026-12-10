// Local development API: reads and writes src/content/posts/*.md for the browser editor.
// Only mounted by the Astro dev server (see integration.mjs); a production build never contains it.
//
// Safeguards, because a local server that writes into your repo must not be drivable by other websites:
//  - every request needs the per-process admin token (header x-admin-token)
//  - Host must be localhost / 127.0.0.1 / [::1]  (blocks DNS rebinding)
//  - state-changing requests must be same-origin  (blocks cross-site forms and fetches)
//  - slugs are validated, resolved paths must stay inside the posts folder, symlinks are never followed
//  - deleting moves the file to .trash/ instead of destroying it
import { mkdir, readdir, readFile, rename, writeFile, lstat, unlink } from 'node:fs/promises';
import { join, resolve, sep, extname } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { assertSlug, validatePostText, summarize, HttpError, MAX_POST_BYTES } from './shared/validate.mjs';
import { gitBlobSha } from './shared/sha.mjs';
import { slugify } from './shared/slug.mjs';

const PREFIX = '/__admin/api/';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = {
  '.png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8,
  '.jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  '.gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  '.webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

export function createDevApi({ root, token }) {
  const postsDir = resolve(root, 'src/content/posts');
  const trashDir = resolve(root, '.trash/posts');
  const uploadsDir = resolve(root, 'public/uploads');
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

  async function postPath(slug) {
    assertSlug(slug);
    const file = resolve(postsDir, `${slug}.md`);
    if (!file.startsWith(postsDir + sep)) throw new HttpError(400, 'Invalid path.');
    return file;
  }
  async function readIfExists(file) {
    try {
      const st = await lstat(file);
      if (st.isSymbolicLink() || !st.isFile()) throw new HttpError(400, 'Refusing to touch a non-regular file.');
      return await readFile(file);
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  async function atomicWrite(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, data, { flag: 'wx' });
    try { await rename(tmp, file); } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  }
  async function readBody(req, limit) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, 'Request body is too large.'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  const readJson = async (req) => {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
    try { return JSON.parse((await readBody(req, MAX_POST_BYTES + 4096)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'Invalid JSON.'); }
  };

  async function handle(req, url) {
    const route = url.pathname.slice(PREFIX.length).split('/').filter(Boolean);
    const method = req.method ?? 'GET';

    if (route[0] === 'ping' && method === 'GET') return { ok: true, mode: 'dev' };

    if (route[0] === 'posts' && route.length === 1 && method === 'GET') {
      const names = (await readdir(postsDir)).filter((n) => n.endsWith('.md') && !n.startsWith('_'));
      const list = [];
      for (const name of names) {
        const buf = await readIfExists(join(postsDir, name)); if (!buf) continue;
        const slug = name.slice(0, -3);
        list.push(summarize(slug, buf.toString('utf8'), { sha: gitBlobSha(buf) }));
      }
      return { posts: list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug)) };
    }

    if (route[0] === 'posts' && route.length === 2) {
      const slug = route[1], file = await postPath(slug);
      if (method === 'GET') {
        const buf = await readIfExists(file);
        if (!buf) throw new HttpError(404, 'No such post.');
        return { slug, raw: buf.toString('utf8'), sha: gitBlobSha(buf) };
      }
      if (method === 'PUT') {
        const body = await readJson(req);
        validatePostText(body.raw);
        const current = await readIfExists(file);
        if (body.create === true) { if (current) throw new HttpError(409, 'A post with this slug already exists.'); }
        else {
          if (!current) throw new HttpError(404, 'No such post.');
          if (body.sha !== gitBlobSha(current)) throw Object.assign(new HttpError(409, 'The file changed on disk since you opened it.'), { sha: gitBlobSha(current) });
        }
        await mkdir(postsDir, { recursive: true });
        const data = Buffer.from(body.raw, 'utf8');
        await atomicWrite(file, data);
        return { slug, sha: gitBlobSha(data), created: !current };
      }
      if (method === 'DELETE') {
        const current = await readIfExists(file);
        if (!current) throw new HttpError(404, 'No such post.');
        const sha = url.searchParams.get('sha');
        if (sha && sha !== gitBlobSha(current)) throw new HttpError(409, 'The file changed on disk since you opened it.');
        await mkdir(trashDir, { recursive: true });
        const dest = join(trashDir, `${slug}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
        await rename(file, dest);
        return { ok: true, trashedTo: dest.slice(resolve(root).length + 1) };
      }
    }

    if (route[0] === 'images' && route.length === 1 && method === 'POST') {
      const name = url.searchParams.get('name') ?? '';
      const ext = extname(name).toLowerCase();
      const check = IMAGE_TYPES[ext];
      if (!check) throw new HttpError(400, 'Only png, jpg, gif and webp images are allowed.');
      const data = await readBody(req, MAX_IMAGE_BYTES);
      if (!data.length || !check(data)) throw new HttpError(400, 'File content does not match its extension.');
      const stem = slugify(name.slice(0, -ext.length)) || 'image';
      await mkdir(uploadsDir, { recursive: true });
      let file = `${stem}${ext === '.jpeg' ? '.jpg' : ext}`;
      for (let i = 2; await readIfExists(join(uploadsDir, file)); i++) file = `${stem}-${i}${ext === '.jpeg' ? '.jpg' : ext}`;
      await atomicWrite(join(uploadsDir, file), data);
      return { url: `/uploads/${file}`, bytes: data.length };
    }

    throw new HttpError(404, 'Unknown admin API route.');
  }

  /** Connect-style middleware. */
  return async function adminDevApi(req, res, next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith(PREFIX)) return next();
    const send = (status, payload) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // A rejected request may leave an unread body on the socket; don't let the client reuse that connection.
      if (status >= 400) res.setHeader('Connection', 'close');
      res.end(JSON.stringify(payload));
    };
    try {
      const host = String(req.headers.host ?? '');
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) throw new HttpError(403, 'Admin API only answers on localhost.');
      if (!same(req.headers['x-admin-token'] ?? '', token)) throw new HttpError(401, 'Missing or wrong admin token.');
      if (req.method !== 'GET') {
        const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
        if (origin && origin !== `http://${host}`) throw new HttpError(403, 'Cross-origin request refused.');
        if (site && site !== 'same-origin') throw new HttpError(403, 'Cross-site request refused.');
      }
      send(200, await handle(req, url));
    } catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.message, ...(e.sha ? { sha: e.sha } : {}) });
      else { console.error('[admin api]', e); send(500, { error: 'Internal error.' }); }
    }
  };
}
