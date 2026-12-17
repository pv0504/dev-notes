// The live preview renderer. It mirrors Astro's markdown pipeline (same plugins, same order, same options)
// so what you see in the editor is what the published page renders. Runs in the browser and in Node.
//
// Astro order: parse -> GFM -> smartypants -> remark plugins -> remark-rehype -> rehype plugins -> raw HTML -> stringify.
// Expressive Code is registered after the site's own rehype plugins, exactly as astro-expressive-code does.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkSmartypants from 'remark-smartypants';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import rehypeStringify from 'rehype-stringify';
import rehypeExpressiveCode from 'rehype-expressive-code';
import remarkCallouts from '../../plugins/remark-callouts.mjs';
import remarkMermaid from '../../plugins/remark-mermaid.mjs';
import rehypeEnhance from '../../plugins/rehype-enhance.mjs';
import rehypeBaseUrl from '../../plugins/rehype-base-url.mjs';
import ecOptions from '../../../ec.options.mjs';
import { visit } from 'unist-util-visit';
import GithubSlugger from 'github-slugger';

// Astro adds ids to every heading that lacks one (rehypeHeadingIds). Same rule here.
function rehypeHeadingIds() {
  return (tree) => {
    const slugger = new GithubSlugger();
    visit(tree, 'element', (node) => {
      if (!/^h[0-6]$/.test(node.tagName)) return;
      let text = '';
      visit(node, (child, _i, parent) => {
        if (child.type === 'element' || parent == null) return;
        if (child.type === 'raw' && /^\n?<.*>\n?$/.test(child.value)) return;
        if ((child.type === 'text' || child.type === 'raw') && 'value' in child) text += child.value;
      });
      node.properties ||= {};
      if (typeof node.properties.id !== 'string') node.properties.id = slugger.slug(text);
    });
  };
}

export function createRenderer({ base = '/', ec = ecOptions } = {}) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkSmartypants)
    .use(remarkMath, { singleDollarTextMath: false })
    .use(remarkCallouts)
    .use(remarkMermaid)
    .use(remarkRehype, { allowDangerousHtml: true, passThrough: [] })
    .use(rehypeKatex)
    .use(rehypeBaseUrl, { base })
    .use(rehypeEnhance)
    .use(rehypeExpressiveCode, ec)
    .use(rehypeHeadingIds)
    .use(rehypeRaw)
    .use(rehypeStringify, { allowDangerousHtml: true })
    .freeze();
  /** @param {string} markdown body only (no frontmatter) */
  return async (markdown) => String(await processor.process(markdown));
}
