// One interface, two implementations:
//  - "dev":    the local dev-server API (src/admin/dev-api.mjs), writes files straight into src/content/posts
//  - "github": the Cloudflare Worker (workers/admin-api), which commits to GitHub. The browser only ever holds a
//              short-lived session token; the GitHub credentials live in the Worker.
import cfg from 'virtual:admin-config';
import { BASE } from './ui.js';

const TOKEN_KEY = 'admin:session';

export class ApiError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

export function captureSessionFromUrl() {
  const m = /^#token=([\w.-]+)$/.exec(location.hash);
  if (!m) return;
  sessionStorage.setItem(TOKEN_KEY, m[1]);
  history.replaceState(null, '', location.pathname + location.search);   // keep the token out of history and the address bar
}

function readSession() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.exp * 1000 < Date.now()) { sessionStorage.removeItem(TOKEN_KEY); return null; }
    return { login: payload.login, exp: payload.exp, token };
  } catch { sessionStorage.removeItem(TOKEN_KEY); return null; }
}

export function createBackend() {
  const dev = cfg.mode === 'dev';
  const root = dev ? '/__admin/api' : `${cfg.apiUrl}/api`;

  async function req(method, path, { body, raw, query, contentType } = {}) {
    const headers = dev ? { 'x-admin-token': cfg.devToken } : { authorization: `Bearer ${readSession()?.token ?? ''}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (contentType) headers['content-type'] = contentType;
    const qs = query ? '?' + new URLSearchParams(query) : '';
    let res;
    try { res = await fetch(root + path + qs, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }); }
    catch { throw new ApiError(0, dev ? 'Could not reach the dev server.' : 'Could not reach the admin API. Check PUBLIC_ADMIN_API_URL and your network.'); }
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status}).`, { sha: data?.sha });
    return data;
  }

  return {
    mode: cfg.mode,
    user: () => (dev ? { login: 'local' } : readSession()),
    isAuthed: () => dev || !!readSession(),
    login() { location.href = `${cfg.apiUrl}/auth/login?return=${encodeURIComponent(location.origin + BASE + '/admin/')}`; },
    logout() { sessionStorage.removeItem(TOKEN_KEY); location.href = `${BASE}/admin/`; },
    list: async () => (await req('GET', '/posts')).posts,
    get: (slug) => req('GET', `/posts/${slug}`),
    save: ({ slug, raw, sha, create, message }) => req('PUT', `/posts/${slug}`, { body: { raw, sha, create: !!create, message } }),
    remove: (slug, sha) => req('DELETE', `/posts/${slug}`, { query: sha ? { sha } : undefined }),
    async uploadImage(file) {
      return req('POST', '/images', { raw: await file.arrayBuffer(), query: { name: file.name }, contentType: 'application/octet-stream' });
    },
  };
}
