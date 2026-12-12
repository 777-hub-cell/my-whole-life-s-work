import { h, pageTitle, subHeader, spinner, emptyState, errorState, actionSheet, toast, fmtBytes, fmtDate, fmtTime, fmtUptime, sampleBadge } from '../ui.js';
import { icon } from '../icons.js';
import { filesApi, systemApi } from '../api.js';
import { state, set, prefs } from '../store.js';
import { makeZip, saveBlob } from '../zip.js';
import * as drafts from '../editor/session.js';
import { APP_VERSION, BUILD_DATE, SAMPLE_MODE } from '../config.js';

export async function mount(view, ctx) {
  const pages = { backups, export: exportPage, security, history, settings, about };
  if (ctx.sub && pages[ctx.sub]) {
    view.append(subHeader(
      { backups: 'Backups', export: 'Export', security: 'Security', history: 'Update history', settings: 'Settings', about: 'About MSCC' }[ctx.sub],
      () => ctx.go('#/more')));
    return pages[ctx.sub](view, ctx);
  }
  return menu(view, ctx);
}

function menu(view, ctx) {
  const items = [
    ['backups', 'archive', 'Backups', 'Not configured on this server yet'],
    ['export', 'download', 'Export', 'Download MSCC project files'],
    ['security', 'shield', 'Security', 'Current sign-in status'],
    ['history', 'history', 'Update history', 'View previous updates and versions'],
    ['settings', 'settings', 'Settings', 'Manage Control Centre preferences'],
    ['about', 'info', 'About MSCC', 'Version and system information'],
  ];
  view.append(
    pageTitle('More'),
    h('div', { class: 'group' }, items.map(([id, ic, t, s]) =>
      h('button', { class: 'row', on: { click: () => ctx.go('#/more/' + id) } },
        h('span', { class: 'lead' }, icon(ic, 22)),
        h('span', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 's' }, s)),
        icon('chevR', 18, 'chev'))))
  );
}

/* ---------- Backups ---------- */
async function backups(view) {
  view.append(
    h('div', { class: 'card', style: 'padding:18px;display:flex;flex-direction:column;gap:10px' },
      h('h2', {}, 'Backups are not connected'),
      h('p', { class: 'muted' }, 'This MSCC release does not yet have a server-side backup and restore service. No sample backups are shown, and no restore action is available.'),
      h('p', { class: 'note' }, 'Do not treat a project ZIP export as a restorable server backup.'))
  );
}

/* ---------- Export ---------- */
async function exportPage(view) {
  const btn = h('button', { class: 'btn primary', on: { click: run } }, icon('download', 18), 'Export project ZIP');
  async function run() {
    btn.disabled = true;
    try {
      const entries = await filesApi.exportAll();
      saveBlob(makeZip(entries), 'mscc-source-' + new Date().toISOString().slice(0, 10) + '.zip');
      toast('Export ready', 'success');
    } catch (e) { toast('Export failed: ' + e.message, 'error'); }
    btn.disabled = false;
  }
  view.append(
    h('div', { class: 'card', style: 'padding:18px;display:flex;flex-direction:column;gap:14px' },
      h('p', {}, 'Download the source files currently exposed by the MSCC file browser as a ZIP.'),
      h('p', { class: 'muted', style: 'font-size:13.5px' }, 'This is not a full server backup. Private runtime data, credentials, hidden paths, binary files and files outside the browser allowlist are excluded.'),
      btn),
    SAMPLE_MODE ? sampleBadge() : null);
}

/* ---------- Security ---------- */
async function security(view) {
  view.append(
    h('div', { class: 'card', style: 'padding:18px;display:flex;flex-direction:column;gap:10px' },
      h('h2', {}, 'This browser is signed in'),
      h('p', { class: 'muted' }, 'MSCC uses an HttpOnly server session with same-origin and CSRF protection for Control Centre actions.'),
      h('p', { class: 'note' }, 'The current API does not expose a list of other signed-in browsers or remote session revocation. Signing out here ends this browser session.'))
  );
}

/* ---------- Update history ---------- */
async function history(view) {
  let alive = true;
  const host = h('div', {}, spinner());
  view.append(host, SAMPLE_MODE ? sampleBadge() : null);
  try {
    const [list, info] = await Promise.all([systemApi.history(), systemApi.info()]);
    if (!alive) return;
    host.replaceChildren(
      h('dl', { class: 'card kv', style: 'margin-bottom:14px' },
        h('dt', {}, 'Installed'), h('dd', {}, info.version),
        h('dt', {}, 'Available'), h('dd', {}, info.available || 'None')),
      list.length
        ? h('div', { class: 'group' }, list.map((u) =>
            h('div', { class: 'row' },
              h('span', { class: 'grow' },
                h('div', { class: 't', style: 'font-size:15px' }, u.from + ' → ' + u.to),
                h('div', { class: 's' }, fmtDate(u.ts) + ' · ' + u.note)),
              h('span', { class: 'pill ' + (u.outcome === 'success' ? 'ok' : 'err') }, u.outcome === 'success' ? 'Succeeded' : 'Failed'))))
        : emptyState('No updates yet.'));
  } catch { host.replaceChildren(errorState('Could not load update history.')); }
  return () => { alive = false; };
}

/* ---------- Settings ---------- */
async function settings(view) {
  const p = prefs.get();
  const toggle = (label, sub, key, after) => {
    const input = h('input', { type: 'checkbox', 'aria-label': label });
    input.checked = !!p[key];
    input.addEventListener('change', () => { prefs.set({ [key]: input.checked }); after?.(); });
    return h('label', { class: 'row' }, h('span', { class: 'grow' }, h('div', { class: 't', style: 'font-size:15px' }, label), sub ? h('div', { class: 's' }, sub) : null), h('span', { class: 'switch' }, input));
  };

  view.append(
    h('div', { class: 'section-title', style: 'margin-top:4px' }, 'Preferences'),
    h('div', { class: 'group' },
      toggle('Live log updates', 'Refresh activity while Logs is open', 'liveLogs'),
      toggle('Word wrap in editor', null, 'wrapEditor'),
      toggle('Larger text', null, 'largeText', () => document.body.classList.toggle('large-text', prefs.get().largeText))),
    h('div', { class: 'section-title' }, 'GitHub updater'),
    h('div', { class: 'card', style: 'padding:16px' },
      h('div', { class: 'row', style: 'padding:0;min-height:0' },
        h('span', { class: 'grow' }, h('div', { class: 't' }, 'Repository'), h('div', { class: 's mono' }, '777-hub-cell/my-whole-life-s-work · mscc-azure')),
        h('span', { class: 'pill' }, 'Not connected')),
      h('p', { class: 'note' }, 'The authenticated GitHub updater is not installed in this MSCC server release. No access token is stored or requested here. Update is disabled until archive verification, backup, rollback and health checks are available.')),
  );
}

/* ---------- About ---------- */
async function about(view) {
  let alive = true;
  const host = h('div', {}, spinner());
  view.append(host);
  try {
    const i = await systemApi.info();
    if (!alive) return;
    host.replaceChildren(
      h('div', { class: 'section-title', style: 'margin-top:4px' }, 'Control Centre'),
      h('dl', { class: 'card kv' },
        h('dt', {}, 'App version'), h('dd', {}, APP_VERSION),
        h('dt', {}, 'Build'), h('dd', {}, BUILD_DATE),
        h('dt', {}, 'Data'), h('dd', {}, SAMPLE_MODE ? 'Sample (no backend)' : 'Live'),
        h('dt', {}, 'Installed as app'), h('dd', {}, state.standalone ? 'Yes' : 'No')),
      h('div', { class: 'section-title' }, 'MSCC'),
      h('dl', { class: 'card kv' },
        h('dt', {}, 'Version'), h('dd', {}, i.version),
        h('dt', {}, 'Uptime'), h('dd', {}, fmtUptime(i.uptimeMs)),
        h('dt', {}, 'Runtime'), h('dd', {}, i.runtime),
        h('dt', {}, 'Platform'), h('dd', {}, i.platform),
        h('dt', {}, 'Memory'), h('dd', {}, i.memory),
        h('dt', {}, 'Disk'), h('dd', {}, i.disk)),
      SAMPLE_MODE ? sampleBadge() : null);
  } catch { host.replaceChildren(errorState('Could not load system information.')); }
  return () => { alive = false; };
}
