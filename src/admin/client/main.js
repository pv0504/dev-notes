import { captureSessionFromUrl, createBackend, ApiError } from './backend.js';
import { h, href, toast } from './ui.js';

captureSessionFromUrl();
const backend = createBackend();
const page = document.body.dataset.page;
const app = document.getElementById('app');

// header: nav highlight, theme toggle, mode badge, sign out
const path = location.pathname.replace(/\/+$/, '');
const navKey = page === 'dashboard' ? 'dashboard' : page === 'posts' ? 'posts' : path.endsWith('/new') ? 'new' : 'posts';
document.querySelector(`[data-nav="${navKey}"]`)?.setAttribute('aria-current', 'page');
document.getElementById('adm-theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; localStorage.setItem('theme', next);
});
const badge = document.getElementById('adm-mode');
badge.hidden = false; badge.dataset.mode = backend.mode;
badge.textContent = backend.mode === 'dev' ? 'Local files' : backend.user() ? `@${backend.user().login} · GitHub` : 'GitHub';
badge.title = backend.mode === 'dev' ? 'Saving writes Markdown files in src/content/posts' : 'Saving commits to the GitHub repository';
if (backend.mode !== 'dev' && backend.user()) {
  const out = document.getElementById('adm-signout'); out.hidden = false; out.addEventListener('click', () => backend.logout());
}

function loginScreen(message) {
  app.replaceChildren(h('div', { class: 'adm-login' },
    h('h1', { class: 'adm-h1' }, 'Sign in'),
    h('p', { class: 'adm-sub' }, message ?? 'The admin saves posts by committing to your GitHub repository. Sign in with the GitHub account that owns it.'),
    h('button', { class: 'adm-btn primary', type: 'button', onClick: () => backend.login() }, 'Sign in with GitHub'),
    h('p', { class: 'adm-login-foot' }, h('a', { href: href('/') }, '← Back to the site'))));
}

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason instanceof ApiError && e.reason.status === 401 && backend.mode !== 'dev') { sessionStorage.removeItem('admin:session'); loginScreen('Your session expired. Please sign in again.'); }
});

const loaders = { dashboard: () => import('./dashboard.js'), posts: () => import('./posts.js'), editor: () => import('./editor.js') };

(async () => {
  if (!backend.isAuthed()) return loginScreen();
  try {
    const mod = await loaders[page]();
    await mod.mount({ app, backend });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return loginScreen('Your session is not valid. Please sign in again.');
    console.error(e);
    app.replaceChildren(h('div', { class: 'adm-page' }, h('div', { class: 'adm-error-box' }, h('b', {}, 'Something went wrong. '), e.message ?? String(e))));
    toast(e.message ?? 'Error', 'error');
  }
})();
export { href };
