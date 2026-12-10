import { visit } from 'unist-util-visit';

// Prefixes site-absolute links and images ("/uploads/a.png", "/posts/x/") with the deployment base path,
// so they keep working when the site is served from a sub-path such as /dev-notes/ on GitHub Pages.
// Does nothing when base is "/" or empty.
export default function rehypeBaseUrl(options = {}) {
  const base = String(options.base ?? '/').replace(/\/+$/, '');
  return (tree) => {
    if (!base) return;
    const fix = (value) => (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith(base + '/') && value !== base ? base + value : value);
    visit(tree, 'element', (node) => {
      if (node.tagName === 'img' && node.properties?.src) node.properties.src = fix(node.properties.src);
      if (node.tagName === 'a' && node.properties?.href) node.properties.href = fix(node.properties.href);
    });
  };
}
