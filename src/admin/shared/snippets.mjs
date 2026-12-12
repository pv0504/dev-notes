// Markdown snippets the editor toolbar inserts. Pure functions, so they are easy to test.
export const CALLOUT_TYPES = [
  ['note', 'Note'], ['tip', 'Tip'], ['important', 'Important'], ['warning', 'Warning'], ['caution', 'Caution'],
  ['example', 'Example'], ['observation', 'Observation'], ['complexity', 'Complexity analysis'], ['details', 'Collapsible section'],
];

const quote = (text) => text.split('\n').map((l) => (l.trim() ? `> ${l}` : '>')).join('\n');

/** fold: '' (never), '-' (collapsed) or '+' (open). type "details" is always collapsible. */
export function calloutMarkdown({ type = 'note', title = '', fold = '', body = '' }) {
  const head = `> [!${type.toUpperCase()}]${fold}${title.trim() ? ' ' + title.trim().replace(/\s+/g, ' ') : ''}`;
  return body.trim() ? `${head}\n${quote(body.trim())}` : head + '\n> ';
}

export function complexityMarkdown({ title = '', time = '', space = '', notes = '' }) {
  const parts = [];
  if (time.trim()) parts.push(`**Time:** ${time.trim()}`);
  if (space.trim()) parts.push(`**Space:** ${space.trim()}`);
  if (notes.trim()) parts.push(notes.trim());
  return calloutMarkdown({ type: 'complexity', title, body: parts.join('\n\n') });
}

export function tableMarkdown(rows, cols, align = []) {
  const header = Array.from({ length: cols }, (_, i) => `Column ${i + 1}`);
  const rule = Array.from({ length: cols }, (_, i) => ({ left: ':---', center: ':---:', right: '---:' }[align[i]] ?? '---'));
  const line = (cells) => `| ${cells.join(' | ')} |`;
  const body = Array.from({ length: Math.max(0, rows - 1) }, () => line(Array(cols).fill('   ')));
  return [line(header), line(rule), ...body].join('\n');
}

export const mathInline = (tex) => `$$${tex.trim()}$$`;
export const mathBlock = (tex) => `$$\n${tex.trim()}\n$$`;
export const linkMarkdown = (text, url) => `[${text}](${url.trim()})`;
export const imageMarkdown = (alt, url, title = '') => `![${alt}](${url.trim()}${title ? ` "${title.replace(/"/g, "'")}"` : ''})`;
