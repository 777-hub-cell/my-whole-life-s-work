import { h, pageTitle, searchBox, spinner, errorState, confirmDialog, promptDialog, toast, sampleBadge } from '../ui.js';
import { icon } from '../icons.js';
import { envApi } from '../api.js';
import { state, set } from '../store.js';
import { SAMPLE_MODE } from '../config.js';

const MASK = '•'.repeat(10);

export async function mount(view) {
  let alive = true;
  let items = []; // { key, sensitive, value, isNew, editing, next, removed, shown }
  let query = '';
  const timers = new Map();

  const listHost = h('div');
  const saveBtn = h('button', { class: 'btn primary', disabled: true, on: { click: save } }, 'Save changes');
  const discardBtn = h('button', { class: 'btn ghost', hidden: true, on: { click: discard } }, 'Discard changes');
  const hint = h('p', { class: 'note' });

  view.append(
    pageTitle('ENV'),
    searchBox('Search variables', (v) => { query = v.toLowerCase(); applyFilter(); }),
    h('div', { class: 'section-title' }, 'Environment variables'),
    listHost,
    h('div', { class: 'env-foot' },
      h('span', {}, 'Only server-approved variables can be edited. Secrets are write-only.')),
    h('div', { class: 'env-actions' }, saveBtn, discardBtn),
    hint,
    SAMPLE_MODE ? sampleBadge() : null
  );

  const changed = (it) => it.isNew || it.removed || it.next !== undefined;
  const dirtyCount = () => items.filter((it) => changed(it) && !(it.isNew && it.removed)).length;
  state.guard = { isDirty: () => dirtyCount() > 0, message: 'Your ENV changes have not been saved.' };

  function refreshControls() {
    const n = dirtyCount();
    saveBtn.disabled = n === 0;
    saveBtn.textContent = n ? 'Save changes (' + n + ')' : 'Save changes';
    discardBtn.hidden = n === 0;
    hint.textContent = state.restartRequired
      ? 'Restart required: saved changes take effect after MSCC restarts.'
      : 'You will be asked to confirm before anything is saved. A restart may be needed.';
  }

  async function load() {
    listHost.replaceChildren(spinner());
    try {
      const rows = await envApi.list();
      if (!alive) return;
      items = rows.map((r) => ({ key: r.key, sensitive: r.sensitive, value: r.value, editable: r.editable === true, shown: false }));
      draw();
    } catch {
      if (alive) listHost.replaceChildren(errorState('Could not load variables.', load));
    }
  }

  function draw() {
    listHost.replaceChildren(
      items.length
        ? h('div', { class: 'group' }, items.map(row))
        : h('div', { class: 'empty' }, h('p', {}, 'No variables yet.'))
    );
    applyFilter();
    refreshControls();
  }

  function applyFilter() {
    listHost.querySelectorAll('.env-item').forEach((n) => { n.hidden = !!query && !n.dataset.key.toLowerCase().includes(query); });
  }

  function displayValue(it) {
    if (it.next !== undefined) return it.shown || !it.sensitive ? it.next : MASK;
    if (it.sensitive) return it.shown && it.value != null ? it.value : MASK;
    return it.value ?? '';
  }

  function row(it) {
    const input = h('input', {
      class: 'input', value: displayValue(it), readOnly: !it.editing || it.removed, spellcheck: false, autocomplete: 'off', autocapitalize: 'off',
      'aria-label': it.key + ' value',
      placeholder: it.editing && it.sensitive && it.next === undefined ? 'Enter new value' : '',
    });
    // Sensitive values begin empty when editing so the browser never needs the old secret.
    if (it.editing && it.sensitive && it.next === undefined && !it.isNew) input.value = '';
    input.addEventListener('input', () => { it.next = input.value; refreshControls(); wrap.classList.add('changed'); });

    const eye = null;
    const edit = it.editable ? h('button', { class: 'icon-btn', 'aria-label': 'Edit ' + it.key, style: 'color:var(--violet)', on: { click: () => {
      it.editing = !it.editing;
      if (!it.editing && it.next === undefined) it.shown = false;
      redrawRow(it);
    } } }, icon(it.editing ? 'check' : 'pencil', 18)) : null;
    const del = null;

    const wrap = h('div', { class: 'env-item' + (changed(it) ? ' changed' : '') + (it.removed ? ' removed' : ''), dataset: { key: it.key } },
      h('div', { class: 'env-top' },
        h('span', { class: 'env-key' }, it.key, it.isNew ? h('span', { class: 'pill tag' }, 'new') : null, it.removed ? h('span', { class: 'pill warn tag' }, 'will be removed') : null),
        h('span', { style: 'display:flex' }, del, edit)),
      h('div', { class: 'env-field' }, input, eye));
    return wrap;
  }

  function redrawRow(it) {
    const old = listHost.querySelector('.env-item[data-key="' + CSS.escape(it.key) + '"]');
    old?.replaceWith(row(it));
    applyFilter();
    refreshControls();
  }

  async function toggleShow(it) {
    if (it.sensitive) { toast('Stored secrets cannot be revealed in the browser.', 'info'); return; }
    if (it.shown) { hide(it); return; }
    if (it.next === undefined && it.value == null && !it.isNew) {
      try {
        it.value = await envApi.reveal(it.key);
      } catch (e) {
        toast('Could not reveal: ' + e.message, 'error');
        return;
      }
    }
    it.shown = true;
    redrawRow(it);
    // Revealed secrets re-mask themselves, and are dropped from memory unless being edited.
    clearTimeout(timers.get(it.key));
    timers.set(it.key, setTimeout(() => hide(it), 15000));
  }
  function hide(it) {
    it.shown = false;
    if (it.sensitive && it.next === undefined) it.value = null;
    redrawRow(it);
  }

  async function addVar() {
    const name = await promptDialog({
      title: 'Add variable', label: 'Name (A-Z, 0-9, _)', placeholder: 'MY_VARIABLE', confirm: 'Add',
      validate: (v) => {
        if (!/^[A-Z_][A-Z0-9_]*$/.test(v)) return 'Use capital letters, digits and underscores only.';
        if (/^(GITHUB|GH_)/.test(v)) return 'GitHub credentials are managed under More > Settings.';
        if (items.some((i) => i.key === v)) return 'That variable already exists.';
      },
    });
    if (!name) return;
    items.push({ key: name, sensitive: envApi.isSensitiveName(name), value: '', isNew: true, editing: true, next: '', shown: !envApi.isSensitiveName(name) });
    draw();
    listHost.querySelector('.env-item[data-key="' + CSS.escape(name) + '"] input')?.focus();
  }

  async function discard() {
    const ok = await confirmDialog({ title: 'Discard changes?', body: 'All unsaved ENV edits will be lost.', confirm: 'Discard', danger: true });
    if (ok) load();
  }

  async function save() {
    const pending = items.filter((it) => changed(it) && !(it.isNew && it.removed));
    if (!pending.length) return;
    const removed = pending.filter((p) => p.removed).map((p) => p.key);
    const lines = pending.map((p) => (p.removed ? 'Remove ' : p.isNew ? 'Add ' : 'Change ') + p.key);
    const ok = await confirmDialog({
      title: 'Save ' + pending.length + ' change' + (pending.length > 1 ? 's' : '') + '?',
      body: lines.join('\n') + '\n\nOnly server-approved values can be changed. MSCC may need a restart before these take effect.' + (removed.length ? '\nRemoved variables cannot be recovered from here.' : ''),
      confirm: 'Save', danger: removed.length > 0,
    });
    if (!ok) return;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving';
    try {
      const res = await envApi.save(pending.map((p) => p.removed
        ? { key: p.key, remove: true }
        : { key: p.key, value: p.next, sensitive: p.sensitive }));
      toast('Saved', 'success');
      if (res.restartRequired) set({ restartRequired: true });
      await load();
    } catch (e) {
      toast(e.message, 'error');
      refreshControls();
    }
  }

  await load();
  return () => { alive = false; timers.forEach(clearTimeout); };
}
