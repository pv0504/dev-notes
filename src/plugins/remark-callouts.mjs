import { visit } from 'unist-util-visit';

// Turns GitHub-style alerts into styled callouts:
//   > [!NOTE]  > [!TIP]  > [!IMPORTANT]  > [!WARNING]  > [!CAUTION]
//   > [!EXAMPLE]  > [!OBSERVATION]  > [!COMPLEXITY]  > [!DETAILS]
// An optional custom title can follow the marker: > [!TIP] Rule of thumb
// A fold marker right after the bracket makes the callout collapsible:
//   > [!NOTE]- Title      collapsed by default
//   > [!NOTE]+ Title      open by default
// [!DETAILS] is always collapsible (collapsed unless marked with +).
export const CALLOUT_LABELS = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
  example: 'Example',
  observation: 'Observation',
  complexity: 'Complexity',
  details: 'Details',
};

const MARKER = new RegExp(`^\\[!(${Object.keys(CALLOUT_LABELS).join('|')})\\]([+-]?)[ \\t]*([^\\n]*)\\n?`, 'i');

export default function remarkCallouts() {
  return (tree) => {
    visit(tree, 'blockquote', (node) => {
      const first = node.children[0];
      if (first?.type !== 'paragraph') return;
      const text = first.children[0];
      if (text?.type !== 'text') return;
      const match = text.value.match(MARKER);
      if (!match) return;

      const type = match[1].toLowerCase();
      const fold = match[2];
      const custom = match[3].trim();
      const title = custom || CALLOUT_LABELS[type];
      // With a custom title the CSS prints the kind before it: "Warning. The name is a trap".
      const kind = custom && type !== 'details' ? { 'data-kind': CALLOUT_LABELS[type] } : {};
      const foldable = fold !== '' || type === 'details';
      text.value = text.value.slice(match[0].length);
      if (!text.value) first.children.shift();
      if (first.children.length === 0) node.children.shift();

      node.data = foldable
        ? {
            hName: 'details',
            hProperties: { className: ['callout', `callout-${type}`], ...(fold === '+' ? { open: true } : {}) },
          }
        : {
            hName: 'aside',
            hProperties: { className: ['callout', `callout-${type}`], role: 'note' },
          };
      node.children.unshift({
        type: 'paragraph',
        data: { hName: foldable ? 'summary' : 'p', hProperties: { className: ['callout-title'], ...kind } },
        children: [{ type: 'text', value: title }],
      });
    });
  };
}
