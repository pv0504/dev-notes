// Tiny DOM helpers, modal dialogs and toasts. No framework.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [n, val] of Object.entries(v)) {
        n.startsWith('--')
          ? el.style.setProperty(n, val)
          : (el.style[n] = val);
      }
    }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['value', 'checked', 'disabled', 'hidden', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const BASE = (document.body.dataset.base ?? '/').replace(/\/+$/, '');
export const href = (path) => BASE + path;

export function toast(message, kind = 'info', ms = 3600) {
  const box = document.getElementById('adm-toasts');
  const el = h('div', { class: `adm-toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  box.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? Math.max(ms, 6000) : ms);
}

/**
 * Open a modal. Resolves with onSubmit()'s return value, or null if cancelled.
 * onSubmit may return false to keep the dialog open (for validation).
 */
export function openModal({ title, content, wide = false, submitLabel = 'OK', cancelLabel = 'Cancel', danger = false, onSubmit, hideCancel = false }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const finish = (value) => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); previous?.focus?.(); resolve(value); };
    const submit = async () => { const r = onSubmit ? await onSubmit() : true; if (r !== false) finish(r === undefined ? true : r); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox'))) { e.preventDefault(); submit(); }
    };
    const dialog = h('div', { class: `adm-dialog${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, title), h('div', { class: 'body' }, content),
      h('footer', {}, !hideCancel && h('button', { class: 'adm-btn', type: 'button', onClick: () => finish(null) }, cancelLabel),
        h('button', { class: `adm-btn ${danger ? 'danger' : 'primary'}`, type: 'button', onClick: submit }, submitLabel)));
    const backdrop = h('div', { class: 'adm-backdrop', onMousedown: (e) => { if (e.target === backdrop) finish(null); } }, dialog);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKey, true);
    (dialog.querySelector('[autofocus]') ?? dialog.querySelector('input, textarea, select'))?.focus();
  });
}

export const confirmDialog = ({ title, message, confirmLabel = 'Confirm', danger = false }) =>
  openModal({ title, content: h('p', { style: { margin: 0 } }, message), submitLabel: confirmLabel, danger }).then((v) => v === true);

export const fmtDate = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); fn(...a); }; return d; };
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';
