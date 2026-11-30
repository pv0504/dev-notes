import { visit, SKIP } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import GithubSlugger from 'github-slugger';

// Small presentation tweaks for rendered articles:
// - ids + hover anchors on h2-h4
// - horizontally scrollable wrapper around tables
// - external links open in a new tab
export default function rehypeEnhance() {
  return (tree) => {
    const slugger = new GithubSlugger();

    visit(tree, 'element', (node, index, parent) => {
      if (/^h[2-4]$/.test(node.tagName)) {
        node.properties ??= {};
        if (!node.properties.id) node.properties.id = slugger.slug(toString(node));
        node.children.push({
          type: 'element',
          tagName: 'a',
          properties: {
            className: ['heading-anchor'],
            href: `#${node.properties.id}`,
            ariaLabel: 'Link to this section',
          },
          children: [],
        });
        return SKIP;
      }

      if (node.tagName === 'table' && parent && index !== undefined) {
        parent.children[index] = {
          type: 'element',
          tagName: 'div',
          properties: { className: ['table-wrap'] },
          children: [node],
        };
        return SKIP;
      }

      if (node.tagName === 'a' && typeof node.properties?.href === 'string' && /^https?:\/\//.test(node.properties.href)) {
        node.properties.target = '_blank';
        node.properties.rel = ['noopener', 'noreferrer'];
      }
    });
  };
}
