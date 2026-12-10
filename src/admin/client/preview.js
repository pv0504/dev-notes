import { BASE } from './ui.js';

let rendererPromise;
/** Lazily loads the shared renderer (Expressive Code + KaTeX + remark/rehype). Heavy, so only on editor pages. */
export function getRenderer() {
  rendererPromise ??= import('../shared/render.mjs').then((m) => m.createRenderer({ base: BASE || '/' }));
  return rendererPromise;
}

/** Put rendered HTML in `el` and re-create scripts so Expressive Code's copy button initialises. */
export function mountHtml(el, html) {
  el.innerHTML = html;
  for (const old of el.querySelectorAll('script')) {
    const s = document.createElement('script');
    for (const a of old.attributes) s.setAttribute(a.name, a.value);
    s.textContent = old.textContent;
    old.replaceWith(s);
  }
}
