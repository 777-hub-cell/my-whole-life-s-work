import { icon } from './icons.js';

/** Tiny hyperscript helper. Text goes through textContent, so user data is never parsed as HTML. */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return e;
}

export const $ = (s, r = document) => r.querySelector(s);

export function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}
export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour12: false });
}
export function fmtDate(ts) {
  return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return Math.floor(s / 86400) + ' d ago';
}
export function fmtUptime(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 60) return m + ' min';
  const hh = Math.floor(m / 60);
  if (hh < 48) return hh + ' h ' + (m % 60) + ' min';
  return Math.floor(hh / 24) + ' d ' + (hh % 24) + ' h';
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/* ---------- Toasts ---------- */
export function toast(message, kind = 'info') {
  const host = $('#toasts');
  const t = h('div', { class: 'toast ' + kind, role: kind === 'error' ? 'alert' : 'status' }, message);
  host.append(t);
  setTimeout(() => t.classList.add('out'), kind === 'error' ? 5200 : 2800);
  setTimeout(() => t.remove(), kind === 'error' ? 5600 : 3200);
}

/* ---------- Modal + sheet ---------- */
let openLayers = 0;
export function showLayer(kind, build) {
  return layer(kind, build);
}
function layer(kind, build) {
  const host = $('#layers');
  const prevFocus = document.activeElement;
  const backdrop = h('div', { class: 'backdrop' });
  const box = h('div', { class: kind, role: 'dialog', 'aria-modal': 'true' });
  const wrap = h('div', { class: 'layer ' + kind + '-wrap' }, backdrop, box);
  host.append(wrap);
  openLayers++;
  document.body.classList.add('has-layer');
  requestAnimationFrame(() => wrap.classList.add('in'));
  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('in');
    setTimeout(() => wrap.remove(), 180);
    openLayers--;
    if (!openLayers) document.body.classList.remove('has-layer');
    prevFocus?.focus?.();
    api.resolve?.(result);
  };
  const api = { close, box, resolve: null };
  backdrop.addEventListener('click', () => close(undefined));
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close(undefined);
  });
  build(box, close);
  const first = box.querySelector('[autofocus],input,textarea,select') || box.querySelector('button');
  setTimeout(() => first?.focus?.(), 60);
  return new Promise((res) => (api.resolve = res));
}

export function confirmDialog({ title, body, confirm = 'Confirm', danger = false, cancel = 'Cancel', extra }) {
  return layer('modal', (box, close) => {
    box.append(
      h('h2', { class: 'modal-title' }, title),
      body ? h('p', { class: 'modal-body' }, body) : null,
      extra || null,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn ghost', on: { click: () => close(false) } }, cancel),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), on: { click: () => close(true) } }, confirm)
      )
    );
  }).then((v) => v === true);
}

export function promptDialog({ title, label, value = '', confirm = 'Save', placeholder = '', validate }) {
  return layer('modal', (box, close) => {
    const input = h('input', { class: 'input', value, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': label || title });
    const err = h('p', { class: 'field-error', hidden: true });
    const submit = () => {
      const v = input.value.trim();
      const msg = validate?.(v);
      if (msg) {
        err.textContent = msg;
        err.hidden = false;
        return;
      }
      close(v);
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    box.append(
      h('h2', { class: 'modal-title' }, title),
      label ? h('label', { class: 'field-label' }, label) : null,
      input,
      err,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn ghost', on: { click: () => close(null) } }, 'Cancel'),
        h('button', { class: 'btn primary', on: { click: submit } }, confirm)
      )
    );
    setTimeout(() => {
      input.focus();
      const dot = value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : value.length);
    }, 80);
  });
}

/** Bottom sheet of actions: items = [{ label, icon, danger, onSelect }] */
export function actionSheet(title, items) {
  return layer('sheet', (box, close) => {
    box.append(
      h('div', { class: 'sheet-grab' }),
      title ? h('div', { class: 'sheet-title' }, title) : null,
      ...items.map((it) =>
        it === 'sep'
          ? h('div', { class: 'sheet-sep' })
          : h('button', {
              class: 'sheet-item' + (it.danger ? ' danger' : ''),
              disabled: it.disabled,
              on: { click: () => { close(); setTimeout(() => it.onSelect(), 140); } },
            }, icon(it.icon, 20), h('span', {}, it.label))
      )
    );
  });
}

export function chooseDialog({ title, options, confirm = 'Select' }) {
  return layer('modal', (box, close) => {
    let sel = null;
    const btn = h('button', { class: 'btn primary', disabled: true, on: { click: () => close(sel) } }, confirm);
    const list = h('div', { class: 'choose-list', role: 'listbox' },
      options.map((o) =>
        h('button', {
          class: 'choose-item', role: 'option',
          on: { click: (e) => {
            sel = o.value;
            btn.disabled = false;
            list.querySelectorAll('.choose-item').forEach((n) => n.classList.remove('on'));
            e.currentTarget.classList.add('on');
          } },
        }, icon('folder', 18), h('span', {}, o.label || '/ (root)'))
      )
    );
    box.append(
      h('h2', { class: 'modal-title' }, title),
      list,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn ghost', on: { click: () => close(null) } }, 'Cancel'), btn)
    );
  });
}

/* ---------- Shared bits ---------- */
export function pageTitle(text, ...right) {
  return h('div', { class: 'page-head' }, h('h1', {}, text), right.length ? h('div', { class: 'page-head-r' }, right) : null);
}

export function searchBox(placeholder, onInput, value = '') {
  const input = h('input', { class: 'input search', type: 'search', placeholder, value, autocomplete: 'off', spellcheck: false, 'aria-label': placeholder });
  input.addEventListener('input', debounce(() => onInput(input.value), 160));
  return h('div', { class: 'searchbox' }, icon('search', 18), input);
}

export function spinner(label = 'Loading') {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spin' }), h('span', {}, label));
}

export function emptyState(text, sub) {
  return h('div', { class: 'empty' }, h('p', {}, text), sub ? h('p', { class: 'muted' }, sub) : null);
}

export function errorState(message, retry) {
  return h('div', { class: 'empty' },
    h('p', {}, message || 'Something went wrong.'),
    retry ? h('button', { class: 'btn', on: { click: retry } }, 'Try again') : null);
}

export function sampleBadge() {
  return h('div', { class: 'sample-note' }, icon('info', 14), h('span', {}, 'Sample data. Actions here do not change the real server.'));
}

/** Sub-page header with back arrow, used by the More pages. */
export function subHeader(title, onBack) {
  return h('div', { class: 'page-head sub' },
    h('button', { class: 'icon-btn', 'aria-label': 'Back', on: { click: onBack } }, icon('chevL', 22)),
    h('h1', {}, title));
}

/** Three-way choice: resolves to 'a' | 'b' | null (cancel). */
export function threeWayDialog({ title, body, a, b, danger = 'b' }) {
  return layer('modal', (box, close) => {
    box.append(
      h('h2', { class: 'modal-title' }, title),
      body ? h('p', { class: 'modal-body' }, body) : null,
      h('div', { class: 'modal-actions', style: 'flex-wrap:wrap' },
        h('button', { class: 'btn ghost', on: { click: () => close(null) } }, 'Cancel'),
        h('button', { class: 'btn ' + (danger === 'b' ? 'danger' : ''), on: { click: () => close('b') } }, b),
        h('button', { class: 'btn ' + (danger === 'a' ? 'danger' : 'primary'), on: { click: () => close('a') } }, a))
    );
  });
}
