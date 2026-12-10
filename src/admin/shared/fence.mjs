// Code fences: the info string after ``` is where Expressive Code reads the title, highlighted lines and notes.
// This module turns that string into a plain object (for the visual code dialog) and back again.
//
//   cpp title="euler_tour.hpp" mark={18,22} note="18|Entering a node" note="22|Leaving a node"
//
// Anything it does not understand is kept verbatim in `extra`, so editing a block never drops settings.

export const LANGUAGES = [
  ['cpp', 'C++'], ['c', 'C'], ['python', 'Python'], ['java', 'Java'], ['bash', 'Bash'], ['shell', 'Shell session'],
  ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['rust', 'Rust'], ['go', 'Go'], ['sql', 'SQL'],
  ['json', 'JSON'], ['yaml', 'YAML'], ['html', 'HTML'], ['css', 'CSS'], ['markdown', 'Markdown'], ['text', 'Plain text'],
];

export function parseRanges(src) {
  const out = new Set();
  for (const part of String(src).split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b) && i - a < 5000; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

export function formatRanges(lines) {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(',');
}

export const emptyFence = () => ({ lang: 'cpp', title: '', lineNumbers: undefined, startLine: undefined, wrap: undefined, mark: [], ins: [], del: [], textMarks: [], notes: [], extra: [] });

const clean = (s) => String(s).replace(/"/g, "'").replace(/\s*\n\s*/g, ' ').trim();

export function parseFenceInfo(info) {
  const model = emptyFence();
  let rest = String(info ?? '').trim();
  const lang = /^[^\s{="']+/.exec(rest);
  model.lang = lang ? lang[0] : '';
  rest = rest.slice(model.lang.length);
  const re = /\s*(?:(\w+)=\{([^}]*)\}|(\w+)="((?:[^"\\]|\\.)*)"|(\w+)='((?:[^'\\]|\\.)*)'|(\w+)=(\/(?:[^/\\]|\\.)+\/\w*)|(\w+)=(\w+)|\{([^}]*)\}|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\/(?:[^/\\]|\\.)+\/\w*)|(\w+))/y;
  let m;
  while (rest && (m = re.exec(rest)) && m[0].length) {
    rest = rest.slice(m[0].length); re.lastIndex = 0;
    const token = m[0].trim();
    const [kr, rr, ks, sv, ks2, sv2, kx, rx, kv, vv, bare, tq, tq2, trx, flag] = m.slice(1);
    const lines = (v) => parseRanges(v);
    if (kr && ['mark', 'ins', 'del'].includes(kr)) model[kr].push(...lines(rr));
    else if (bare !== undefined) model.mark.push(...lines(bare));
    else if ((ks ?? ks2) === 'title') model.title = ks ? sv : sv2;
    else if ((ks ?? ks2) === 'note') {
      const nm = /^\s*(\d+)\s*\|\s*([\s\S]*)$/.exec(ks ? sv : sv2);
      if (nm) model.notes.push({ line: Number(nm[1]), text: nm[2] }); else model.extra.push(token);
    }
    else if ((ks ?? ks2) && ['mark', 'ins', 'del'].includes(ks ?? ks2)) model.textMarks.push({ text: ks ? sv : sv2, kind: ks ?? ks2 });
    else if (kx && ['mark', 'ins', 'del'].includes(kx)) model.textMarks.push({ text: rx, kind: kx, regex: true });
    else if (kv === 'showLineNumbers') model.lineNumbers = vv !== 'false';
    else if (kv === 'startLineNumber') model.startLine = Number(vv) || undefined;
    else if (kv === 'wrap') model.wrap = vv !== 'false';
    else if (tq !== undefined || tq2 !== undefined) model.textMarks.push({ text: tq ?? tq2, kind: 'mark' });
    else if (trx) model.textMarks.push({ text: trx, kind: 'mark', regex: true });
    else if (flag === 'showLineNumbers') model.lineNumbers = true;
    else if (flag === 'wrap') model.wrap = true;
    else model.extra.push(token);
  }
  if (rest.trim()) model.extra.push(rest.trim());
  for (const k of ['mark', 'ins', 'del']) model[k] = [...new Set(model[k])].sort((a, b) => a - b);
  model.notes.sort((a, b) => a.line - b.line);
  return model;
}

export function buildFenceInfo(model) {
  const t = [model.lang || 'text'];
  if (model.title) t.push(`title="${clean(model.title)}"`);
  if (model.lineNumbers === true) t.push('showLineNumbers'); else if (model.lineNumbers === false) t.push('showLineNumbers=false');
  if (model.startLine) t.push(`startLineNumber=${model.startLine}`);
  if (model.wrap !== undefined) t.push(model.wrap ? 'wrap' : 'wrap=false');
  if (model.mark.length) t.push(`mark={${formatRanges(model.mark)}}`);
  if (model.ins.length) t.push(`ins={${formatRanges(model.ins)}}`);
  if (model.del.length) t.push(`del={${formatRanges(model.del)}}`);
  for (const tm of model.textMarks) {
    const body = tm.regex ? tm.text : (tm.text.includes('"') ? `'${tm.text}'` : `"${tm.text}"`);
    t.push(tm.kind === 'mark' ? body : `${tm.kind}=${body}`);
  }
  for (const n of [...model.notes].sort((a, b) => a.line - b.line)) if (n.text.trim()) t.push(`note="${n.line}|${clean(n.text)}"`);
  t.push(...model.extra);
  return t.join(' ');
}

/** A complete fenced block, with a fence long enough to survive backticks inside the code. */
export function fenceText(model, code) {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${buildFenceInfo(model)}\n${code.replace(/\n$/, '')}\n${fence}`;
}

/** Find the fenced block that contains `pos`. Returns offsets for the whole block, its info string and its code. */
export function findFenceAt(text, pos) {
  const lines = text.split('\n');
  let offset = 0, open = null;
  for (const line of lines) {
    const lineStart = offset, lineEnd = offset + line.length;
    offset = lineEnd + 1;
    const f = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ''));
    if (!f) continue;
    if (!open) { open = { from: lineStart, fence: f[2], info: f[3].trim(), infoFrom: lineStart + f[1].length + f[2].length, infoTo: lineEnd, codeFrom: lineEnd + 1 }; continue; }
    if (f[2][0] === open.fence[0] && f[2].length >= open.fence.length && !f[3].trim()) {
      const block = { ...open, to: lineEnd, codeTo: Math.max(open.codeFrom, lineStart - 1) };
      if (pos >= block.from && pos <= block.to) return { ...block, code: text.slice(block.codeFrom, block.codeTo) };
      open = null;
    }
  }
  return null;
}
