// Turns ```mermaid code blocks into diagram placeholders:
//   <div class="mermaid-diagram"><pre class="mermaid-source">…source…</pre></div>
// ```mermaid sketch draws it hand-drawn, in Excalidraw's style and font (adds the class "sketch").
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
          hProperties: { className: ['mermaid-diagram', ...(/\bsketch\b/i.test(node.meta ?? '') ? ['sketch'] : [])] },
          hChildren: [{ type: 'element', tagName: 'pre', properties: { className: ['mermaid-source'] }, children: [{ type: 'text', value: node.value }] }],
        },
      };
    });
  };
}
