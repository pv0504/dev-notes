// Expressive Code plugin: inline notes at the end of a code line.
//
//   ```cpp title="euler_tour.hpp" mark={18,22} note="18|Entering a node" note="22|Leaving a node"
//
// Each note="<line>|<text>" attaches a small annotation after that line (1-based, relative to the block).
// Notes are display-only: the copy button still copies just the code.
import { definePlugin } from '@expressive-code/core';
import { h } from '@expressive-code/core/hast';

/** @param {string[]} raw */
export function parseNotes(raw) {
  const notes = new Map();
  for (const entry of raw) {
    const m = /^\s*(\d+)\s*\|\s*([\s\S]+?)\s*$/.exec(entry);
    if (!m) continue;
    const line = Number(m[1]);
    notes.set(line, notes.has(line) ? `${notes.get(line)} ${m[2]}` : m[2]);
  }
  return notes;
}

export function pluginLineNotes() {
  return definePlugin({
    name: 'Line notes',
    baseStyles: `
      .ec-note {
        display: inline-block;
        margin-inline-start: 1.6em;
        padding: 0.05em 0.6em;
        border-radius: 4px;
        background: var(--accent-soft, rgba(80, 120, 220, 0.12));
        color: var(--accent-text, inherit);
        font-family: var(--ec-uiFontFml);
        font-size: 0.78em;
        line-height: 1.5;
        white-space: nowrap;
        vertical-align: 0.05em;
        user-select: none;
      }
      .ec-note::before { content: '\\2190\\00a0'; opacity: 0.75; }
    `,
    hooks: {
      postprocessRenderedLine: ({ codeBlock, renderData, lineIndex }) => {
        const notes = parseNotes(codeBlock.metaOptions.getStrings('note'));
        const text = notes.get(lineIndex + 1);
        if (!text) return;
        const target =
          renderData.lineAst.children.find(
            (c) => c.type === 'element' && Array.isArray(c.properties?.className) ? c.properties.className.includes('code') : c.type === 'element' && c.properties?.className === 'code',
          ) ?? renderData.lineAst;
        target.children.push(h('span.ec-note', text));
      },
    },
  });
}
