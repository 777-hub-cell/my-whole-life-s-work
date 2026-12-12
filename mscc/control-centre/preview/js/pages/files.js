import { h, pageTitle, searchBox, spinner, emptyState, errorState, confirmDialog, promptDialog, chooseDialog, actionSheet, toast, fmtBytes, fmtAgo, sampleBadge } from '../ui.js';
import { icon } from '../icons.js';
import { filesApi } from '../api.js';
import { state, set, prefs } from '../store.js';
import { makeZip, saveBlob } from '../zip.js';
import * as drafts from '../editor/session.js';
import { SAMPLE_MODE } from '../config.js';

const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const RUNTIME = /^(src|commands|config)\//;
const manageable = (path) => path === 'custom-commands' || path.startsWith('custom-commands/');
const manageableItem = (path) => path.startsWith('custom-commands/');

export async function mount(view, ctx) {
  if (ctx.sub === 'edit') {
    const { mountEditor } = await import('../editor/editor.js');
    return mountEditor(view, ctx);
  }
  return browser(view, ctx);
}

/* ================= Browser ================= */
async function browser(view, ctx) {
  let alive = true;
  const path = ctx.params.path || '';
  state.filesPath = path;
  let rows = [];
  let query = '';
  const selected = new Set();

  const listHost = h('div');
  const selHost = h('div');
  const bulkHost = h('div');
  const crumbHost = h('div', { class: 'crumbs' });
  const canCreateHere = manageable(path);
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true, disabled: true });

  view.append(
    pageTitle('Files'),
    searchBox('Search files and folders', (v) => { query = v.trim(); selected.clear(); load(); }),
    h('div', { class: 'file-actions' },
      h('button', { class: 'btn sm', disabled: !canCreateHere, title: canCreateHere ? '' : 'Only custom commands can be created here', on: { click: () => create('file') } }, 'New command'),
      h('button', { class: 'btn sm', disabled: !canCreateHere, title: canCreateHere ? '' : 'Only custom command folders can be created here', on: { click: () => create('dir') } }, 'New folder')),
    crumbHost, selHost, listHost, bulkHost, fileInput,
    SAMPLE_MODE ? sampleBadge() : null
  );

  function drawCrumbs() {
    const parts = path ? path.split('/') : [];
    const nodes = [h('button', { on: { click: () => ctx.go('#/files') } }, 'root')];
    let acc = '';
    parts.forEach((p) => {
      acc = acc ? acc + '/' + p : p;
      const target = acc;
      nodes.push(icon('chevR', 14), h('button', { on: { click: () => ctx.go('#/files?path=' + encodeURIComponent(target)) } }, p));
    });
    nodes.push(h('button', { class: 'export', on: { click: exportProject } }, 'Export browsable source'));
    crumbHost.replaceChildren(...nodes);
  }

  async function load() {
    drawCrumbs();
    listHost.replaceChildren(spinner());
    try {
      rows = query ? await filesApi.search(query) : await filesApi.list(path);
      if (!alive) return;
      draw();
    } catch (e) {
      if (!alive) return;
      listHost.replaceChildren(errorState(e.message === 'Folder not found' ? 'This folder no longer exists.' : 'Could not load files.', e.message === 'Folder not found' ? () => ctx.go('#/files') : load));
    }
  }

  function draw() {
    // drop selections that vanished
    [...selected].forEach((p) => { if (!rows.some((r) => r.path === p)) selected.delete(p); });
    if (!rows.length) {
      selHost.replaceChildren();
      bulkHost.replaceChildren();
      listHost.replaceChildren(emptyState(query ? 'No files or folders match "' + query + '".' : 'This folder is empty.'));
      return;
    }
    const all = h('input', { class: 'check', type: 'checkbox', 'aria-label': 'Select all' });
    all.checked = selected.size === rows.length;
    all.indeterminate = selected.size > 0 && selected.size < rows.length;
    all.addEventListener('change', () => {
      all.checked ? rows.forEach((r) => selected.add(r.path)) : selected.clear();
      draw();
    });
    selHost.replaceChildren(h('div', { class: 'selbar' },
      h('label', {}, all, h('span', {}, selected.size ? h('span', { class: 'count' }, selected.size + ' selected') : 'Select all'))));

    listHost.replaceChildren(h('div', { class: 'group' }, rows.map(item)));

    bulkHost.replaceChildren(selected.size
      ? h('div', { class: 'bulkbar' },
          h('button', { class: 'btn sm', on: { click: bulkDownload } }, icon('download', 16), 'Download'),
          selectedRowsAreManageable() ? h('button', { class: 'btn sm', on: { click: bulkDelete } }, icon('trash', 16), 'Delete') : null)
      : '');
  }

  function selectedRowsAreManageable() {
    const picked = rows.filter((r) => selected.has(r.path));
    return picked.length > 0 && picked.every((r) => manageableItem(r.path));
  }

  function item(r) {
    const cb = h('input', { class: 'check', type: 'checkbox', 'aria-label': 'Select ' + r.name });
    cb.checked = selected.has(r.path);
    cb.addEventListener('change', () => { cb.checked ? selected.add(r.path) : selected.delete(r.path); draw(); });
    const isDir = r.type === 'dir';
    return h('div', { class: 'frow' + (cb.checked ? ' sel' : '') },
      cb,
      h('button', { class: 'open', on: { click: () => openItem(r) } },
        icon(isDir ? 'folder' : /\.(js|json|mjs|ts|css|html)$/i.test(r.name) ? 'code' : 'file', 24, 'type'),
        h('span', { style: 'min-width:0' },
          h('div', { class: 'name' }, h('span', {}, r.name), drafts.isDirtyPath(r.path) ? h('i', { class: 'dirty-dot', title: 'Unsaved changes' }) : null),
          h('div', { class: 'meta' }, isDir ? 'Folder' : fmtBytes(r.size)),
          query ? h('div', { class: 'path' }, parentOf(r.path) || 'root') : null)),
      h('button', { class: 'icon-btn', 'aria-label': 'Actions for ' + r.name, on: { click: () => menu(r) } }, icon('dotsV', 20)));
  }

  function openItem(r) {
    if (r.type === 'dir') { query = ''; ctx.go('#/files?path=' + encodeURIComponent(r.path)); }
    else ctx.go('#/files/edit?path=' + encodeURIComponent(r.path));
  }

  function menu(r) {
    const actions = [
      { label: r.type === 'dir' ? 'Open' : 'Open / edit', icon: r.type === 'dir' ? 'folder' : 'pencil', onSelect: () => openItem(r) },
      { label: 'Download' + (r.type === 'dir' ? ' as ZIP' : ''), icon: 'download', onSelect: () => download([r]) },
    ];
    if (manageableItem(r.path)) actions.push(
      { label: 'Rename', icon: 'pencil', onSelect: () => rename(r) },
      'sep',
      { label: 'Delete', icon: 'trash', danger: true, onSelect: () => remove([r]) },
    );
    actionSheet(r.name, actions);
  }

  async function create(type) {
    const name = await promptDialog({
      title: type === 'dir' ? 'New folder' : 'New file', label: 'Name', confirm: 'Create',
      validate: (v) => (!v ? 'Enter a name.' : /[\/\\]/.test(v) ? 'Names cannot contain slashes.' : v === '.' || v === '..' ? 'Invalid name.' : ''),
    });
    if (!name) return;
    try {
      const p = await filesApi.create(path, name, type);
      toast((type === 'dir' ? 'Folder' : 'File') + ' created', 'success');
      if (type === 'file') ctx.go('#/files/edit?path=' + encodeURIComponent(p));
      else load();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function rename(r) {
    const name = await promptDialog({
      title: 'Rename', label: 'New name', value: r.name, confirm: 'Rename',
      validate: (v) => (!v ? 'Enter a name.' : /[\/\\]/.test(v) ? 'Names cannot contain slashes.' : ''),
    });
    if (!name || name === r.name) return;
    try { const np = await filesApi.rename(r.path, name); drafts.remap(r.path, np); toast('Renamed', 'success'); selected.clear(); load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function duplicate(r) {
    try { await filesApi.duplicate(r.path); toast('Duplicated', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function move(list) {
    let folders;
    try { folders = await filesApi.folders(); } catch { toast('Could not load folders', 'error'); return; }
    const blocked = (f) => list.some((r) => r.type === 'dir' && (f === r.path || f.startsWith(r.path + '/')));
    const dest = await chooseDialog({
      title: 'Move ' + (list.length === 1 ? '"' + list[0].name + '"' : list.length + ' items') + ' to',
      options: folders.filter((f) => !blocked(f)).map((f) => ({ value: f, label: f })),
      confirm: 'Move here',
    });
    if (dest == null) return;
    try {
      for (const r of list) { const np = await filesApi.move(r.path, dest); drafts.remap(r.path, np); }
      toast('Moved', 'success');
      selected.clear();
      load();
    } catch (e) { toast(e.message, 'error'); load(); }
  }

  async function remove(list) {
    const runtime = list.some((r) => RUNTIME.test(r.path) || r.type === 'dir');
    const lost = list.flatMap((r) => drafts.dirtyUnder(r.path));
    const ok = await confirmDialog({
      title: list.length === 1 ? 'Delete "' + list[0].name + '"?' : 'Delete ' + list.length + ' items?',
      body: 'This cannot be undone.' + (list.some((r) => r.type === 'dir') ? '\nFolders are deleted with everything inside them.' : '') +
        (runtime ? '\nThis may affect running code until MSCC is restarted.' : '') +
        (lost.length ? '\n\nUnsaved edits in ' + lost.map((t) => t.path.split('/').pop()).join(', ') + ' will be lost.' : ''),
      confirm: 'Delete', danger: true,
    });
    if (!ok) return;
    try {
      await filesApi.remove(list.map((r) => r.path));
      list.forEach((r) => drafts.dropUnder(r.path));
      toast('Deleted', 'success');
      if (runtime) set({ restartRequired: true });
      selected.clear();
      load();
    } catch (e) { toast(e.message, 'error'); load(); }
  }

  async function download(list) {
    try {
      if (list.length === 1 && list[0].type === 'file') {
        const f = await filesApi.read(list[0].path);
        if (typeof f.content !== 'string') { toast('This file cannot be previewed or downloaded by the current server API.', 'error'); return; }
        saveBlob(new Blob([f.content], { type: 'text/plain;charset=utf-8' }), list[0].name);
      } else {
        const entries = await filesApi.exportAll(list.map((r) => r.path), path);
        if (!entries.length) { toast('Nothing to download', 'error'); return; }
        saveBlob(makeZip(entries), (list.length === 1 ? list[0].name : 'selection') + '.zip');
      }
    } catch (e) { toast(e.message, 'error'); }
  }
  const bulkDownload = () => download(rows.filter((r) => selected.has(r.path)));
  const bulkMove = () => move(rows.filter((r) => selected.has(r.path)));
  const bulkDelete = () => remove(rows.filter((r) => selected.has(r.path)));

  async function exportProject() {
    try {
      toast('Preparing ZIP');
      const entries = await filesApi.exportAll();
      saveBlob(makeZip(entries), 'mscc-source-' + new Date().toISOString().slice(0, 10) + '.zip');
    } catch (e) { toast('Export failed: ' + e.message, 'error'); }
  }

  await load();
  return () => { alive = false; };
}
