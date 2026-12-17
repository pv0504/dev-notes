// Draws the diagrams that src/plugins/remark-mermaid.mjs leaves in a page.
// Mermaid is large, so it is only downloaded on pages that contain a diagram.
// Diagrams follow the site's light/dark theme and are redrawn when it changes.
const SELECTOR = '.mermaid-diagram';
const CACHE_MAX = 40;

let mermaidPromise;
let queue = Promise.resolve();
let seq = 0;
let watching = false;
const cache = new Map();   // theme + source -> svg, so a re-render (theme switch, editor preview) is instant

const themeNow = () => (document.documentElement.dataset.theme === 'light' ? 'default' : 'dark');

function remember(key, svg) {
  cache.set(key, svg);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function showError(el, source, err) {
  const pre = document.createElement('pre');
  pre.className = 'mermaid-source';
  pre.textContent = source;
  const msg = document.createElement('pre');
  msg.className = 'mermaid-error';
  msg.textContent = `Diagram error: ${String(err?.message ?? err).trim()}`;
  el.replaceChildren(msg, pre);
  el.dataset.drawn = 'error';
}

async function draw(els) {
  mermaidPromise ??= import('mermaid').then((m) => m.default);
  const mermaid = await mermaidPromise;
  await document.fonts?.ready;   // Mermaid measures label text, so wait for the web fonts
  const theme = themeNow();
  mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict', fontFamily: getComputedStyle(document.body).fontFamily });

  for (const el of els) {
    if (!el.isConnected) continue;
    el.dataset.source ??= el.querySelector('.mermaid-source')?.textContent ?? '';
    const source = el.dataset.source;
    if (el.dataset.drawn === theme) continue;
    const key = `${theme}\n${source}`;
    const id = `mermaid-${++seq}`;
    try {
      let svg = cache.get(key);
      if (!svg) {
        ({ svg } = await mermaid.render(id, source));
        remember(key, svg);
      }
      el.innerHTML = svg;
      el.dataset.drawn = theme;
    } catch (err) {
      showError(el, source, err);
    } finally {
      document.getElementById(`d${id}`)?.remove();   // Mermaid's scratch element, left behind on errors
    }
  }
}

/**
 * Draw every diagram under `root`. Safe to call repeatedly: calls run one at a time.
 * @param {ParentNode} [root]
 */
export function renderDiagrams(root = document) {
  const els = [...root.querySelectorAll(SELECTOR)];
  if (!els.length) return queue;
  if (!watching) {
    watching = true;
    new MutationObserver(() => {
      const all = [...document.querySelectorAll(SELECTOR)].filter((el) => el.dataset.drawn !== 'error');
      if (all.length) queue = queue.then(() => draw(all)).catch(console.error);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  queue = queue.then(() => draw(els)).catch(console.error);
  return queue;
}
