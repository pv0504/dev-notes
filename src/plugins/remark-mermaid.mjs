// Turns ```mermaid code blocks into diagram placeholders:
//   <div class="mermaid-diagram"><pre class="mermaid-source">…source…</pre></div>
// src/scripts/mermaid.js draws them in the browser. Until then (or with JavaScript off)
// the source stays readable. Doing this in remark keeps the block away from Expressive Code,
// which would otherwise highlight it as code.
import { visit } from 'unist-util-visit';

export default function remarkMermaid() {
  return (tree) => {
    visit(tree, 'code', (node, index, parent) => {
      if (node.lang?.toLowerCase() !== 'mermaid' || !parent || index === undefined) return;
      parent.children[index] = {
        type: 'mermaidDiagram',
        data: {
          hName: 'div',
          hProperties: { className: ['mermaid-diagram'] },
          hChildren: [{ type: 'element', tagName: 'pre', properties: { className: ['mermaid-source'] }, children: [{ type: 'text', value: node.value }] }],
        },
      };
    });
  };
}
