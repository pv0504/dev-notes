const BASE = import.meta.env.BASE_URL.replace(/\/+$/, '');

/** Prefix an internal path with the configured base (works for /repo-name/ deployments). */
export function url(path = '/'): string {
  if (/^(https?:|mailto:|#)/.test(path)) return path;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${BASE}${clean}` || '/';
}

/** Strip the base so the current pathname can be compared with nav hrefs. */
export function stripBase(pathname: string): string {
  const p = BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  return p.startsWith('/') ? p : `/${p}`;
}
