import { h, pageTitle, searchBox, spinner, emptyState, errorState, toast, fmtTime, sampleBadge } from '../ui.js';
import { icon } from '../icons.js';
import { logsApi } from '../api.js';
import { prefs } from '../store.js';
import { saveBlob } from '../zip.js';
import { SAMPLE_MODE } from '../config.js';

export async function mount(view) {
  let alive = true;
  let level = 'all';
  let q = '';
  let unsub = null;
  const open = new Set();

  const list = h('div');
  const liveToggle = h('input', { type: 'checkbox', 'aria-label': 'Live updates' });
  liveToggle.checked = prefs.get().liveLogs;
  const refreshBtn = h('button', { class: 'btn link', on: { click: () => load(true) } }, icon('refresh', 16), 'Refresh');

  const chips = h('div', { class: 'chips', role: 'tablist' },
    [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors']].map(([k, label]) =>
      h('button', { class: 'chip' + (k === level ? ' on' : ''), role: 'tab', dataset: { k }, on: { click: (e) => {
        level = k;
        chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.k === k));
        load();
      } } }, label)));

  view.append(
    pageTitle('Logs'),
    searchBox('Search logs', (v) => { q = v; load(); }),
    chips,
    h('div', { class: 'logs-bar' }, h('h2', {}, 'Recent activity'), refreshBtn),
    list,
    h('label', { class: 'live-row' }, h('span', {}, 'Live updates'), h('span', { class: 'switch' }, liveToggle)),
    h('div', { class: 'btn-row split' },
      h('button', { class: 'btn', on: { click: download } }, 'Download logs')),
    SAMPLE_MODE ? sampleBadge() : null
  );

  async function load(manual) {
    if (!list.children.length) list.append(spinner());
    try {
      const rows = await logsApi.list({ level, q });
      if (!alive) return;
      if (!rows.length) {
        list.replaceChildren(emptyState(q || level !== 'all' ? 'No matching entries.' : 'No log entries.'));
        return;
      }
      list.replaceChildren(h('div', { class: 'group' }, rows.map(entry)));
      if (manual) toast('Logs refreshed');
    } catch {
      if (alive) list.replaceChildren(errorState('Could not load logs.', load));
    }
  }

  function entry(l) {
    const isOpen = open.has(l.id);
    const head = h('button', { class: 'log-head', 'aria-expanded': String(isOpen) },
      h('div', { class: 'log-meta' }, h('span', {}, fmtTime(l.ts)), h('span', { class: 'lv ' + l.level }, l.level.toUpperCase()),
        h('span', { style: 'margin-left:auto' }, l.detail ? icon(isOpen ? 'chevD' : 'chevR', 16) : null)),
      h('div', { class: 'log-msg' }, l.message));
    const wrap = h('div', { class: 'log' }, head);
    if (l.detail) {
      const pre = h('pre', { class: 'log-detail', hidden: !isOpen }, l.detail);
      wrap.append(pre);
      head.addEventListener('click', () => {
        const now = pre.hidden;
        pre.hidden = !now;
        head.setAttribute('aria-expanded', String(now));
        now ? open.add(l.id) : open.delete(l.id);
        head.querySelector('.ico:last-child')?.replaceWith(icon(now ? 'chevD' : 'chevR', 16));
      });
    }
    return wrap;
  }

  async function download() {
    try {
      const text = await logsApi.exportText();
      saveBlob(new Blob([text], { type: 'text/plain' }), 'mscc-logs-' + new Date().toISOString().slice(0, 10) + '.txt');
    } catch {
      toast('Could not download logs', 'error');
    }
  }


  function setLive(on) {
    unsub?.();
    unsub = on ? logsApi.subscribe(() => alive && !q && load()) : null;
  }
  liveToggle.addEventListener('change', () => {
    prefs.set({ liveLogs: liveToggle.checked });
    setLive(liveToggle.checked);
  });

  await load();
  setLive(liveToggle.checked);
  return () => { alive = false; unsub?.(); };
}
