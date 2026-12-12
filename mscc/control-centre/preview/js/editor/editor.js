import { h, toast, confirmDialog, promptDialog, threeWayDialog, showLayer, fmtBytes, spinner, errorState } from '../ui.js';
import { icon } from '../icons.js';
import { filesApi } from '../api.js';
import { state as appState, set, prefs } from '../store.js';
import { saveBlob } from '../zip.js';
import * as S from './session.js';
import { loadCM, buildTheme, langFor, detectIndent, detectEol } from './theme.js';

const MAX_BYTES = 1.5 * 1048576;
const RUNTIME = /^(src|commands|config)\//;
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/* Everything stored in CodeMirror states (keymaps, listeners, panels) must only reach the live UI through `cur`,
   because open tabs keep their EditorState across page navigations while the DOM is rebuilt. */
let cm = null;
let C = null; // compartments
const cur = {
  view: null, ctx: null,
  onUpdate() {}, save() {}, saveAll() {}, find() {}, quickOpen() {}, palette() {}, gotoLine() {}, panelFactory: null,
};

/* ====================================================================== */
export async function mountEditor(view, ctx) {
  ctx.fill(true);
  document.body.classList.add('in-editor');
  const leave = () => ctx.go('#/files' + (parentOf((S.active() || { path: ctx.params.path || '' }).path) ? '?path=' + encodeURIComponent(parentOf((S.active() || { path: ctx.params.path }).path)) : ''));

  view.append(spinner('Opening editor'));
  try {
    cm = await loadCM();
  } catch {
    view.replaceChildren(errorState(appState.online ? 'The editor could not be loaded.' : 'The editor is not available offline yet. Open a file once while online.', leave));
    return teardown;
  }
  if (!C) {
    C = Object.fromEntries(['lang', 'lint', 'wrap', 'tab', 'ro', 'ln'].map((k) => [k, new cm.Compartment()]));
  }

  // Make sure the requested file has a tab.
  const wanted = ctx.params.path;
  if (wanted && !S.find(wanted)) {
    const ok = await openIntoSession(wanted);
    if (ok !== true) {
      if (!S.tabs.length) {
        view.replaceChildren(unsupportedView(wanted, ok, leave));
        return teardown;
      }
      toast(ok.message, 'error');
    }
  }
  if (wanted && S.find(wanted)) S.setActive(wanted);
  if (!S.active() && S.tabs.length) S.setActive(S.tabs[S.tabs.length - 1].path);
  if (!S.active()) { leave(); return teardown; }

  /* ---------- DOM ---------- */
  let activeTab = S.active();
  let selectMode = false;
  let autoTimer = null;
  let panel = null;

  const nameEl = h('span', { class: 'nm-t' });
  const dirtyDot = h('span', { class: 'dirty-dot', hidden: true, title: 'Unsaved changes' });
  const pathEl = h('div', { class: 'pth' });
  const saveBtn = h('button', { class: 'icon-btn ed-save', 'aria-label': 'Save', on: { click: () => saveTab(activeTab) } }, icon('save', 20));
  const tabsEl = h('div', { class: 'ed-tabs', role: 'tablist' });
  const host = h('div', { class: 'ed-host' });
  const keysEl = h('div', { class: 'ed-keys', role: 'toolbar', 'aria-label': 'Extra keys' });
  const statusEl = h('div', { class: 'ed-status' });

  const root = h('div', { class: 'ed' },
    h('div', { class: 'ed-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back to files', on: { click: leave } }, icon('chevL', 22)),
      h('div', { class: 'ed-title' }, h('div', { class: 'nm' }, nameEl, dirtyDot), pathEl),
      h('button', { class: 'icon-btn', 'aria-label': 'Find', on: { click: () => openFind(false) } }, icon('search', 20)),
      saveBtn,
      h('button', { class: 'icon-btn', 'aria-label': 'Command palette', on: { click: openPalette } }, icon('command', 20))),
    tabsEl, host, keysEl, statusEl);
  view.replaceChildren(root);
  applyFont(prefs.get().edFont);

  /* ---------- CodeMirror ---------- */
  const { EditorView, EditorState } = cm;
  const edView = new EditorView({ state: activeTab.state, parent: host });
  cur.view = edView;
  cur.ctx = ctx;
  S.touchRecent(activeTab.path);

  // Hooks used by extensions stored inside states
  cur.onUpdate = onUpdate;
  cur.save = () => saveTab(activeTab);
  cur.saveAll = saveAll;
  cur.find = openFind;
  cur.quickOpen = openQuickOpen;
  cur.palette = openPalette;
  cur.gotoLine = openGoto;
  cur.panelFactory = createFindPanel;

  syncPrefsToView();
  renderAll();
  applyScroll();
  buildKeys();
  watchKeyboard();
  attachPinch();

  const unsub = S.subscribe(() => { renderTabs(); renderHeader(); });
  const onWinResize = () => {
    if (edView.hasFocus) requestAnimationFrame(() => edView.dispatch({ effects: EditorView.scrollIntoView(edView.state.selection.main, { y: 'nearest', yMargin: 40 }) }));
  };
  window.addEventListener('resize', onWinResize);

  /* ====================================================================== */
  /* Tabs, header, status                                                   */
  /* ====================================================================== */
  function renderAll() { renderTabs(); renderHeader(); renderStatus(); }

  function renderHeader() {
    nameEl.textContent = baseOf(activeTab.path);
    dirtyDot.hidden = !activeTab.dirty;
    pathEl.textContent = (parentOf(activeTab.path) || 'root') + (activeTab.readOnly ? ' · read-only' : '');
    saveBtn.classList.toggle('on', activeTab.dirty);
    saveBtn.disabled = !activeTab.dirty || !!activeTab.saving;
  }

  function renderTabs() {
    tabsEl.hidden = S.tabs.length < 2;
    root.classList.toggle('one-tab', S.tabs.length < 2);
    const dupes = new Set();
    const seen = new Set();
    S.tabs.forEach((t) => { const b = baseOf(t.path); seen.has(b) ? dupes.add(b) : seen.add(b); });
    tabsEl.replaceChildren(...S.tabs.map((t) => {
      const on = t === activeTab;
      const label = baseOf(t.path) + (dupes.has(baseOf(t.path)) && parentOf(t.path) ? '  ' + parentOf(t.path).split('/').pop() : '');
      return h('div', { class: 'ed-tab' + (on ? ' on' : ''), role: 'tab', 'aria-selected': String(on) },
        h('button', { class: 'ed-tab-b', on: { click: () => switchTo(t) } }, h('span', { class: 'tl' }, label)),
        t.dirty
          ? h('button', { class: 'ed-tab-x dirty', 'aria-label': 'Close ' + baseOf(t.path) + ' (unsaved)', on: { click: () => closeTab(t) } }, h('i', { class: 'dirty-dot' }))
          : h('button', { class: 'ed-tab-x', 'aria-label': 'Close ' + baseOf(t.path), on: { click: () => closeTab(t) } }, icon('x', 14)));
    }));
    tabsEl.querySelector('.ed-tab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  function renderStatus() {
    const st = edView.state;
    const sel = st.selection;
    const head = sel.main.head;
    const line = st.doc.lineAt(head);
    const col = head - line.from + 1;
    let pos = 'Ln ' + line.number + ', Col ' + col;
    if (sel.ranges.length > 1) pos = sel.ranges.length + ' cursors';
    else if (!sel.main.empty) pos += ' (' + Math.abs(sel.main.to - sel.main.from) + ' selected)';
    let errs = 0;
    cm.forEachDiagnostic(st, () => { errs++; });
    const lang = activeTab.lang;
    statusEl.replaceChildren(...[
      h('button', { class: 'sb', on: { click: openGoto } }, pos),
      h('button', { class: 'sb' + (errs ? ' err' : ''), 'aria-label': errs + ' problems', on: { click: openProblems } }, icon(errs ? 'xCircle' : 'check', 13), String(errs)),
      activeTab.readOnly ? h('button', { class: 'sb warn', on: { click: toggleReadOnly } }, icon('lock', 13), 'Read-only') : null,
      h('button', { class: 'sb', on: { click: openIndentPicker } }, activeTab.indentLabel),
      h('span', { class: 'sb static' }, 'UTF-8'),
      h('button', { class: 'sb', on: { click: toggleEol } }, activeTab.eol === '\r\n' ? 'CRLF' : 'LF'),
      h('span', { class: 'sb static lang' }, lang)].filter(Boolean));
  }

  function setFlag() { root.classList.toggle('focus', edView.hasFocus); }

  function onUpdate(u) {
    if (u.view !== edView) return;
    if (u.docChanged) {
      const was = activeTab.dirty;
      activeTab.dirty = computeDirty(activeTab, u.state);
      if (was !== activeTab.dirty) { renderTabs(); S.notify(); }
      renderHeader();
      scheduleAutoSave();
    }
    if (u.focusChanged) setFlag();
    renderStatus();
  }

  const computeDirty = (tab, st) =>
    st.doc.length !== tab.savedNorm.length || tab.eol !== tab.savedEol || st.doc.toString() !== tab.savedNorm;

  function scheduleAutoSave() {
    clearTimeout(autoTimer);
    if (!prefs.get().edAutoSave || !activeTab.dirty || activeTab.readOnly) return;
    autoTimer = setTimeout(() => { if (activeTab.dirty) saveTab(activeTab, { silent: true }); }, 1500);
  }

  function switchTo(tab) {
    if (tab === activeTab) return;
    stash();
    activeTab = tab;
    S.setActive(tab.path);
    S.touchRecent(tab.path);
    edView.setState(tab.state);
    syncPrefsToView();
    history.replaceState(null, '', '#/files/edit?path=' + encodeURIComponent(tab.path));
    window.dispatchEvent(new CustomEvent('mscc:hash', { detail: '#/files/edit?path=' + encodeURIComponent(tab.path) }));
    renderAll();
    applyScroll();
    setFlag();
  }

  function stash() {
    activeTab.state = edView.state;
    activeTab.scrollTop = edView.scrollDOM.scrollTop;
  }
  function applyScroll() {
    requestAnimationFrame(() => { edView.scrollDOM.scrollTop = activeTab.scrollTop || 0; });
  }

  async function closeTab(tab) {
    if (tab.dirty) {
      const choice = await threeWayDialog({
        title: 'Save changes to ' + baseOf(tab.path) + '?',
        body: 'Your changes will be lost if you do not save them.',
        a: 'Save', b: "Don't save", danger: 'b',
      });
      if (!choice) return;
      if (choice === 'a' && !(await saveTab(tab))) return;
    }
    if (tab === activeTab) {
      const idx = S.tabs.indexOf(tab);
      const next = S.tabs[idx + 1] || S.tabs[idx - 1];
      if (next) switchTo(next);
      S.close(tab.path);
      if (!next) { leave(); return; }
    } else S.close(tab.path);
    renderAll();
  }

  /* ====================================================================== */
  /* Saving                                                                 */
  /* ====================================================================== */
  function docTextOf(tab) {
    const st = tab === activeTab ? edView.state : tab.state;
    const t = st.doc.toString();
    return tab.eol === '\r\n' ? t.replace(/\n/g, '\r\n') : t;
  }

  async function saveTab(tab, { silent = false, force = false } = {}) {
    if ((!tab.dirty && !force) || tab.saving) return true;
    if (tab.readOnly) { toast('This file is read-only', 'error'); return false; }
    if (!appState.online) { toast('You are offline. Your changes are kept here but not saved.', 'error'); return false; }
    tab.saving = true;
    renderHeader();
    const text = docTextOf(tab);
    try {
      let r;
      try {
        r = await filesApi.write(tab.path, text, force ? undefined : tab.mtime);
      } catch (e) {
        if (!/changed on the server/i.test(e.message)) throw e;
        const choice = await threeWayDialog({
          title: 'File changed on the server',
          body: baseOf(tab.path) + ' was modified after you opened it.\n\nOverwrite the server version with yours, or reload and lose your edits.',
          a: 'Overwrite', b: 'Reload mine away', danger: 'b',
        });
        if (choice === 'a') r = await filesApi.write(tab.path, text, undefined);
        else if (choice === 'b') { tab.saving = false; await reloadTab(tab, true); return false; }
        else { tab.saving = false; renderHeader(); return false; }
      }
      tab.mtime = r.mtime;
      tab.size = r.size;
      tab.savedNorm = text.replace(/\r\n/g, '\n');
      tab.savedEol = tab.eol;
      const st = tab === activeTab ? edView.state : tab.state;
      tab.dirty = computeDirty(tab, st);
      if (!silent) toast('Saved ' + baseOf(tab.path), 'success');
      if (RUNTIME.test(tab.path)) {
        set({ restartRequired: true });
        if (!silent) toast('Restart MSCC for this change to take effect');
      }
      return true;
    } catch (e) {
      toast('Save failed: ' + e.message, 'error');
      return false;
    } finally {
      tab.saving = false;
      renderHeader();
      renderTabs();
      S.notify();
    }
  }

  async function saveAll() {
    const list = S.dirtyTabs();
    if (!list.length) { toast('Nothing to save'); return; }
    let ok = 0;
    for (const t of list) if (await saveTab(t, { silent: true })) ok++;
    toast(ok === list.length ? 'Saved ' + ok + ' file' + (ok > 1 ? 's' : '') : 'Saved ' + ok + ' of ' + list.length + ' files', ok === list.length ? 'success' : 'error');
  }

  async function reloadTab(tab, quiet) {
    if (!quiet && tab.dirty) {
      const ok = await confirmDialog({ title: 'Reload from server?', body: 'Unsaved edits in ' + baseOf(tab.path) + ' will be replaced.', confirm: 'Reload', danger: true });
      if (!ok) return;
    }
    try {
      const f = await filesApi.read(tab.path);
      const fresh = await makeTab(f);
      tab.state = fresh.state; tab.savedNorm = fresh.savedNorm; tab.savedEol = fresh.savedEol; tab.eol = fresh.eol;
      tab.mtime = f.mtime; tab.size = f.size; tab.dirty = false;
      if (tab === activeTab) { edView.setState(tab.state); syncPrefsToView(); }
      renderAll();
      toast('Reloaded from server');
    } catch (e) { toast(e.message, 'error'); }
  }

  /* ====================================================================== */
  /* Preferences -> view                                                    */
  /* ====================================================================== */
  function syncPrefsToView() {
    const p = prefs.get();
    edView.dispatch({
      effects: [
        C.wrap.reconfigure(p.wrapEditor ? EditorView.lineWrapping : []),
        C.ln.reconfigure(p.edLineNumbers ? [cm.lineNumbers(), cm.highlightActiveLineGutter(), cm.foldGutter()] : []),
        C.tab.reconfigure(tabExt(activeTab)),
        C.ro.reconfigure(roExt(activeTab.readOnly)),
      ],
    });
  }

  function applyFont(px) {
    root.style.setProperty('--ed-fs', px + 'px');
    cur.view?.requestMeasure?.();
  }

  function attachPinch() {
    let pinch = null;
    const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const el = edView.scrollDOM;
    el.addEventListener('touchstart', (e) => { if (e.touches.length === 2) pinch = { d: dist(e), fs: prefs.get().edFont, now: prefs.get().edFont }; }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      pinch.now = Math.max(10, Math.min(24, Math.round(pinch.fs * (dist(e) / pinch.d))));
      applyFont(pinch.now);
    }, { passive: false });
    const end = (e) => { if (pinch && e.touches.length < 2) { prefs.set({ edFont: pinch.now }); toast('Font size ' + pinch.now); pinch = null; } };
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
  }

  function setFont(n) {
    n = Math.max(10, Math.min(24, n));
    prefs.set({ edFont: n });
    applyFont(n);
    toast('Font size ' + n);
  }

  /* ====================================================================== */
  /* Find / replace panel                                                   */
  /* ====================================================================== */
  function createFindPanel(v) {
    const q0 = cm.getSearchQuery(v.state);
    let cs = q0.caseSensitive, re = q0.regexp, ww = q0.wholeWord;
    const find = h('input', { class: 'ff', placeholder: 'Find', value: q0.search, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, enterkeyhint: 'search', 'aria-label': 'Find', 'main-field': 'true' });
    const repl = h('input', { class: 'ff', placeholder: 'Replace', value: q0.replace, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, enterkeyhint: 'done', 'aria-label': 'Replace with' });
    const count = h('span', { class: 'fc' });
    const flag = (label, title, get, toggle) => {
      const b = h('button', { class: 'fb flag' + (get() ? ' on' : ''), title, 'aria-label': title, 'aria-pressed': String(get()), on: { click: () => { toggle(); b.classList.toggle('on', get()); b.setAttribute('aria-pressed', String(get())); commit(true); } } }, label);
      return b;
    };
    const replRow = h('div', { class: 'fr', hidden: true }, repl,
      h('button', { class: 'fb txt', on: { click: () => { cm.replaceNext(v); recount(); } } }, 'Replace'),
      h('button', { class: 'fb txt', on: { click: () => { cm.replaceAll(v); recount(); } } }, 'All'));
    const expand = h('button', { class: 'fb', 'aria-label': 'Toggle replace', on: { click: () => { replRow.hidden = !replRow.hidden; expand.classList.toggle('on', !replRow.hidden); if (!replRow.hidden) repl.focus(); } } }, icon('replace', 18));

    function commit(jump) {
      const sq = new cm.SearchQuery({ search: find.value, caseSensitive: cs, regexp: re, wholeWord: ww, replace: repl.value });
      find.classList.toggle('bad', !!find.value && !sq.valid);
      v.dispatch({ effects: cm.setSearchQuery.of(sq) });
      if (jump && sq.valid && find.value) {
        v.dispatch({ selection: { anchor: v.state.selection.main.from } });
        cm.findNext(v);
      }
      recount();
    }
    function recount() {
      const q = cm.getSearchQuery(v.state);
      if (!find.value) { count.textContent = ''; return; }
      if (!q.valid) { count.textContent = 'Invalid'; return; }
      let n = 0, idx = 0;
      const sel = v.state.selection.main;
      for (const m of q.getCursor(v.state)) { n++; if (m.from === sel.from && m.to === sel.to) idx = n; if (n >= 2000) break; }
      count.textContent = n === 0 ? 'No results' : (idx ? idx : '?') + ' of ' + (n >= 2000 ? '2000+' : n);
    }
    find.addEventListener('input', () => commit(true));
    repl.addEventListener('input', () => commit(false));
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.shiftKey ? cm.findPrevious(v) : cm.findNext(v); recount(); } if (e.key === 'Escape') close(); });
    repl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cm.replaceNext(v); recount(); } if (e.key === 'Escape') close(); });
    const close = () => { cm.closeSearchPanel(v); v.focus(); };

    const dom = h('div', { class: 'ed-find' },
      h('div', { class: 'fr' }, expand, find, count),
      h('div', { class: 'fr opts' },
        flag('Aa', 'Match case', () => cs, () => (cs = !cs)),
        flag('ab', 'Whole word', () => ww, () => (ww = !ww)),
        flag('.*', 'Regular expression', () => re, () => (re = !re)),
        h('span', { class: 'sp' }),
        h('button', { class: 'fb', 'aria-label': 'Previous match', on: { click: () => { cm.findPrevious(v); recount(); } } }, icon('chevU', 18)),
        h('button', { class: 'fb', 'aria-label': 'Next match', on: { click: () => { cm.findNext(v); recount(); } } }, icon('chevD', 18)),
        h('button', { class: 'fb', 'aria-label': 'Close find', on: { click: close } }, icon('x', 18))),
      replRow);

    panel = { dom, find, repl, replRow, expand, recount, v };
    return { dom, top: true, mount() { recount(); }, update(u) { if (u.docChanged || u.selectionSet) recount(); } };
  }

  function openFind(withReplace) {
    const v = edView;
    const sel = v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);
    cm.openSearchPanel(v);
    requestAnimationFrame(() => {
      if (!panel) return;
      if (sel && !sel.includes('\n') && sel.length < 120) { panel.find.value = sel; panel.find.dispatchEvent(new Event('input')); }
      if (withReplace && panel.replRow.hidden) panel.expand.click();
      (withReplace ? panel.repl : panel.find).focus();
      panel.find.select?.();
    });
  }

  /* ====================================================================== */
  /* Go to line, problems, indent, EOL, read-only                           */
  /* ====================================================================== */
  async function openGoto() {
    const total = edView.state.doc.lines;
    const v = await promptDialog({
      title: 'Go to line', label: 'Line number, or line:column (1 to ' + total + ')', placeholder: 'e.g. 42 or 42:8', confirm: 'Go',
      validate: (x) => (/^\d+(:\d+)?$/.test(x) ? '' : 'Enter a number like 42 or 42:8'),
    });
    if (!v) return;
    const [l, c] = v.split(':').map(Number);
    const line = edView.state.doc.line(Math.max(1, Math.min(total, l)));
    const pos = Math.min(line.to, line.from + Math.max(0, (c || 1) - 1));
    edView.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    edView.focus();
  }

  function openProblems() {
    const list = [];
    cm.forEachDiagnostic(edView.state, (d, from, to) => list.push({ d, from, to, line: edView.state.doc.lineAt(from).number }));
    list.sort((a, b) => a.from - b.from);
    showLayer('palette', (box, close) => {
      box.append(h('div', { class: 'pal-head' }, h('h2', { class: 'modal-title', style: 'margin:0' }, 'Problems'), h('button', { class: 'icon-btn', 'aria-label': 'Close', on: { click: () => close() } }, icon('x', 20))));
      box.append(list.length
        ? h('div', { class: 'pal-list' }, list.map((p) => h('button', { class: 'pal-item', on: { click: () => { close(); edView.dispatch({ selection: { anchor: p.from, head: p.to }, effects: EditorView.scrollIntoView(p.from, { y: 'center' }) }); edView.focus(); } } },
            icon('xCircle', 18, 'perr'), h('span', { class: 'pt' }, h('span', {}, p.d.message), h('small', {}, 'Line ' + p.line)))))
        : h('div', { class: 'empty' }, h('p', {}, 'No problems found in this file.')));
    });
  }

  async function openIndentPicker() {
    const opts = [['Spaces: 2', '  '], ['Spaces: 4', '    '], ['Tabs', '\t']];
    showLayer('sheet', (box, close) => {
      box.append(h('div', { class: 'sheet-grab' }), h('div', { class: 'sheet-title' }, 'Indentation for this file'),
        ...opts.map(([label, unit]) => h('button', { class: 'sheet-item', on: { click: () => { close(); setIndent(label, unit); } } }, icon(activeTab.indentLabel === label ? 'check' : 'indent', 20), h('span', {}, label))),
        h('div', { class: 'sheet-sep' }),
        h('button', { class: 'sheet-item', on: { click: () => { close(); convertIndent(); } } }, icon('refresh', 20), h('span', {}, 'Convert existing lines to current setting')));
    });
  }
  function setIndent(label, unit) {
    activeTab.indentLabel = label;
    activeTab.indentUnit = unit;
    edView.dispatch({ effects: C.tab.reconfigure(tabExt(activeTab)) });
    renderStatus();
    toast('Indentation: ' + label);
  }
  function convertIndent() {
    const unit = activeTab.indentUnit;
    const size = unit === '\t' ? 4 : unit.length;
    const changes = [];
    const doc = edView.state.doc;
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      const lead = line.text.match(/^[ \t]*/)[0];
      if (!lead) continue;
      let width = 0;
      for (const ch of lead) width += ch === '\t' ? 4 : 1;
      const levels = Math.floor(width / (unit === '\t' ? 4 : size));
      const rest = width - levels * (unit === '\t' ? 4 : size);
      const repl = unit.repeat(levels) + ' '.repeat(rest);
      if (repl !== lead) changes.push({ from: line.from, to: line.from + lead.length, insert: repl });
    }
    if (!changes.length) { toast('Nothing to convert'); return; }
    edView.dispatch({ changes });
    toast('Converted ' + changes.length + ' lines');
  }

  function toggleEol() {
    activeTab.eol = activeTab.eol === '\r\n' ? '\n' : '\r\n';
    activeTab.dirty = computeDirty(activeTab, edView.state);
    renderAll();
    toast('Line endings: ' + (activeTab.eol === '\r\n' ? 'CRLF' : 'LF') + ' (applied on save)');
  }

  function toggleReadOnly() {
    activeTab.readOnly = !activeTab.readOnly;
    edView.dispatch({ effects: C.ro.reconfigure(roExt(activeTab.readOnly)) });
    renderAll();
    toast(activeTab.readOnly ? 'Read-only on' : 'Read-only off');
  }

  /* ====================================================================== */
  /* Quick open + Command palette                                           */
  /* ====================================================================== */
  function paletteLayer({ placeholder, prefix = '', getItems, onPick, emptyText }) {
    showLayer('palette', (box, close) => {
      const input = h('input', { class: 'input pal-input', placeholder, value: prefix, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'aria-label': placeholder });
      const list = h('div', { class: 'pal-list', role: 'listbox' });
      let items = [];
      let idx = 0;
      let token = 0;
      const paint = () => {
        list.replaceChildren(...(items.length ? items.map((it, i) =>
          h('button', { class: 'pal-item' + (i === idx ? ' on' : ''), role: 'option', 'aria-selected': String(i === idx), on: { click: () => { close(); setTimeout(() => onPick(it), 80); } } },
            icon(it.icon || 'file', 18), h('span', { class: 'pt' }, h('span', {}, it.label), it.hint ? h('small', {}, it.hint) : null), it.dirty ? h('i', { class: 'dirty-dot' }) : null))
          : [h('div', { class: 'empty', style: 'padding:24px' }, h('p', {}, emptyText || 'No results'))]));
        list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
      };
      const refresh = async () => {
        const my = ++token;
        const res = await getItems(input.value.trim());
        if (my !== token) return;
        items = res; idx = 0; paint();
      };
      input.addEventListener('input', refresh);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); paint(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); paint(); }
        else if (e.key === 'Enter' && items[idx]) { e.preventDefault(); const it = items[idx]; close(); setTimeout(() => onPick(it), 80); }
      });
      box.append(h('div', { class: 'pal-head' }, input, h('button', { class: 'icon-btn', 'aria-label': 'Close', on: { click: () => close() } }, icon('x', 20))), list);
      refresh();
      setTimeout(() => input.focus(), 60);
    });
  }

  function openQuickOpen() {
    paletteLayer({
      placeholder: 'Go to file by name',
      emptyText: 'No matching files',
      async getItems(q) {
        if (!q) {
          const seen = new Set();
          const out = [];
          for (const t of S.tabs) { seen.add(t.path); out.push({ path: t.path, label: baseOf(t.path), hint: (parentOf(t.path) || 'root') + ' · open', icon: 'file', dirty: t.dirty }); }
          for (const p of S.recent) if (!seen.has(p)) { seen.add(p); out.push({ path: p, label: baseOf(p), hint: (parentOf(p) || 'root') + ' · recent', icon: 'file' }); }
          return out;
        }
        try {
          const rows = (await filesApi.search(q)).filter((r) => r.type === 'file');
          return rows.map((r) => ({ path: r.path, label: r.name, hint: parentOf(r.path) || 'root', icon: 'file', dirty: S.find(r.path)?.dirty }));
        } catch { return []; }
      },
      onPick: (it) => openFile(it.path),
    });
  }

  function commandList() {
    const v = edView;
    const run = (fn) => () => { fn(v); v.focus(); };
    const isJson = activeTab.lang === 'JSON';
    const p = prefs.get();
    return [
      { label: 'Save', hint: 'Ctrl+S', icon: 'save', run: () => saveTab(activeTab), off: !activeTab.dirty },
      { label: 'Save all', hint: S.dirtyCount() ? S.dirtyCount() + ' unsaved' : '', icon: 'save', run: saveAll, off: !S.dirtyCount() },
      { label: 'Go to file...', hint: 'Ctrl+P', icon: 'search', run: openQuickOpen },
      { label: 'Go to line...', hint: 'Ctrl+G', icon: 'hash', run: openGoto },
      { label: 'Find', hint: 'Ctrl+F', icon: 'search', run: () => openFind(false) },
      { label: 'Find and replace', hint: 'Ctrl+H', icon: 'replace', run: () => openFind(true) },
      { label: 'Show problems', icon: 'xCircle', run: openProblems },
      { label: 'Undo', icon: 'undo', run: run(cm.undo) },
      { label: 'Redo', icon: 'redo', run: run(cm.redo) },
      { label: 'Select all', icon: 'selectAll', run: run(cm.selectAll) },
      { label: 'Expand selection', icon: 'selectAll', run: run(cm.selectParentSyntax) },
      { label: 'Select next occurrence', hint: 'Ctrl+D', icon: 'selectAll', run: run(cm.selectNextOccurrence) },
      { label: 'Select all occurrences', icon: 'selectAll', run: run(cm.selectSelectionMatches) },
      { label: 'Toggle line comment', hint: 'Ctrl+/', icon: 'code', run: run(cm.toggleComment) },
      { label: 'Duplicate line', icon: 'copy', run: run(cm.copyLineDown) },
      { label: 'Delete line', icon: 'trash', run: run(cm.deleteLine) },
      { label: 'Move line up', icon: 'chevU', run: run(cm.moveLineUp) },
      { label: 'Move line down', icon: 'chevD', run: run(cm.moveLineDown) },
      { label: 'Indent', icon: 'indent', run: run(cm.indentMore) },
      { label: 'Outdent', icon: 'outdent', run: run(cm.indentLess) },
      { label: 'Fold all', icon: 'fold', run: run(cm.foldAll) },
      { label: 'Unfold all', icon: 'fold', run: run(cm.unfoldAll) },
      { label: 'Trim trailing whitespace', icon: 'code', run: trimWhitespace },
      { label: 'Sort selected lines', icon: 'list', run: sortLines },
      { label: 'Format JSON', icon: 'code', run: formatJson, off: !isJson, hint: isJson ? '' : 'JSON files only' },
      { label: p.wrapEditor ? 'Turn off word wrap' : 'Turn on word wrap', icon: 'wrap', run: () => { prefs.set({ wrapEditor: !p.wrapEditor }); syncPrefsToView(); } },
      { label: p.edLineNumbers ? 'Hide line numbers' : 'Show line numbers', icon: 'list', run: () => { prefs.set({ edLineNumbers: !p.edLineNumbers }); syncPrefsToView(); } },
      { label: p.edKeys ? 'Hide extra keys row' : 'Show extra keys row', icon: 'kbdOff', run: () => { prefs.set({ edKeys: !p.edKeys }); buildKeys(); } },
      { label: p.edAutoSave ? 'Turn off auto save' : 'Turn on auto save', hint: 'saves 1.5 s after you stop typing', icon: 'save', run: () => { prefs.set({ edAutoSave: !p.edAutoSave }); toast('Auto save ' + (!p.edAutoSave ? 'on' : 'off')); scheduleAutoSave(); } },
      { label: 'Increase font size', hint: p.edFont + ' px', icon: 'textSize', run: () => setFont(prefs.get().edFont + 1) },
      { label: 'Decrease font size', hint: p.edFont + ' px', icon: 'textSize', run: () => setFont(prefs.get().edFont - 1) },
      { label: 'Change indentation...', hint: activeTab.indentLabel, icon: 'indent', run: openIndentPicker },
      { label: activeTab.eol === '\r\n' ? 'Line endings: switch to LF' : 'Line endings: switch to CRLF', icon: 'code', run: toggleEol },
      { label: activeTab.readOnly ? 'Make editable' : 'Make read-only', icon: 'lock', run: toggleReadOnly },
      { label: 'Reload from server', icon: 'refresh', run: () => reloadTab(activeTab) },
      { label: 'Download file', icon: 'download', run: () => saveBlob(new Blob([docTextOf(activeTab)], { type: 'text/plain' }), baseOf(activeTab.path)) },
      { label: 'Copy file path', icon: 'copy', run: () => navigator.clipboard?.writeText(activeTab.path).then(() => toast('Path copied'), () => toast('Could not copy', 'error')) },
      { label: 'Close this tab', icon: 'x', run: () => closeTab(activeTab) },
      { label: 'Close other tabs', icon: 'x', run: closeOthers, off: S.tabs.length < 2 },
      { label: 'Close all tabs', icon: 'x', run: closeAll },
    ];
  }

  function openPalette() {
    const cmds = commandList().filter((c) => !c.off);
    paletteLayer({
      placeholder: 'Type a command',
      emptyText: 'No matching commands',
      getItems: async (q) => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        return cmds.filter((c) => words.every((w) => c.label.toLowerCase().includes(w))).map((c) => ({ ...c }));
      },
      onPick: (it) => it.run(),
    });
  }

  async function closeOthers() {
    for (const t of [...S.tabs]) if (t !== activeTab) { await closeTab(t); if (t.dirty && S.find(t.path)) return; }
  }
  async function closeAll() {
    for (const t of [...S.tabs]) { if (t.dirty) switchTo(t); await closeTab(t); if (S.find(t.path)) return; }
  }

  function trimWhitespace() {
    const changes = [];
    const doc = edView.state.doc;
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      const m = line.text.match(/[ \t]+$/);
      if (m) changes.push({ from: line.to - m[0].length, to: line.to });
    }
    if (!changes.length) { toast('No trailing whitespace'); return; }
    edView.dispatch({ changes });
    toast('Trimmed ' + changes.length + ' line' + (changes.length > 1 ? 's' : ''));
  }

  function sortLines() {
    const st = edView.state;
    const r = st.selection.main;
    const a = st.doc.lineAt(r.from);
    const b = st.doc.lineAt(r.to);
    if (a.number === b.number) { toast('Select two or more lines to sort'); return; }
    const lines = [];
    for (let i = a.number; i <= b.number; i++) lines.push(st.doc.line(i).text);
    const sorted = [...lines].sort((x, y) => x.localeCompare(y));
    edView.dispatch({ changes: { from: a.from, to: b.to, insert: sorted.join('\n') } });
  }

  function formatJson() {
    const st = edView.state;
    try {
      const out = JSON.stringify(JSON.parse(st.doc.toString()), null, activeTab.indentUnit === '\t' ? '\t' : activeTab.indentUnit.length) + '\n';
      if (out === st.doc.toString()) { toast('Already formatted'); return; }
      edView.dispatch({ changes: { from: 0, to: st.doc.length, insert: out } });
      toast('Formatted');
    } catch (e) { toast('Cannot format: ' + e.message, 'error'); }
  }

  /* ====================================================================== */
  /* Opening other files                                                    */
  /* ====================================================================== */
  async function openFile(path) {
    if (S.find(path)) { switchTo(S.find(path)); return; }
    const res = await openIntoSession(path);
    if (res !== true) { toast(res.message, 'error'); return; }
    switchTo(S.find(path));
  }

  /* ====================================================================== */
  /* Extra keys row                                                         */
  /* ====================================================================== */
  function buildKeys() {
    keysEl.hidden = !prefs.get().edKeys;
    if (keysEl.hidden) return;
    const v = edView;
    const after = () => v.focus();
    const exec = (fn) => () => { fn(v); after(); };
    const press = (label, aria, fn, extra = '') => {
      const b = h('button', { class: 'ek ' + extra, 'aria-label': aria, tabindex: '-1' }, typeof label === 'string' ? label : label);
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', () => fn());
      return b;
    };
    const repeat = (label, aria, fn) => {
      const b = h('button', { class: 'ek', 'aria-label': aria, tabindex: '-1' }, label);
      let timer, iv, fired = false;
      const stop = () => { clearTimeout(timer); clearInterval(iv); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); fired = false; timer = setTimeout(() => { fired = true; iv = setInterval(fn, 55); }, 320); });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => b.addEventListener(n, stop));
      b.addEventListener('click', () => { if (fired) { fired = false; return; } fn(); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    const move = (plain, sel) => () => { (selectMode ? sel : plain)(v); after(); };

    const insert = (ch) => () => {
      const st = v.state;
      const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
      const closers = new Set([')', ']', '}']);
      const r = st.selection.main;
      if (pairs[ch]) {
        if (!r.empty) { v.dispatch(st.changeByRange((rg) => ({ changes: [{ from: rg.from, insert: ch }, { from: rg.to, insert: pairs[ch] }], range: cm.EditorSelection.range(rg.from + 1, rg.to + 1) })), { userEvent: 'input.type' }); }
        else if (['"', "'", '`'].includes(ch) && st.sliceDoc(r.from, r.from + 1) === ch) v.dispatch({ selection: { anchor: r.from + 1 } });
        else v.dispatch(st.changeByRange((rg) => ({ changes: { from: rg.from, to: rg.to, insert: ch + pairs[ch] }, range: cm.EditorSelection.cursor(rg.from + 1) })), { userEvent: 'input.type' });
      } else if (closers.has(ch) && r.empty && st.sliceDoc(r.from, r.from + 1) === ch) {
        v.dispatch({ selection: { anchor: r.from + 1 } });
      } else {
        v.dispatch(st.replaceSelection(ch), { userEvent: 'input.type', scrollIntoView: true });
      }
      after();
    };

    const tabKey = () => {
      const st = v.state;
      const multi = st.doc.lineAt(st.selection.main.from).number !== st.doc.lineAt(st.selection.main.to).number;
      (multi ? cm.indentMore : cm.insertTab)(v);
      after();
    };

    const selBtn = press('Sel', 'Extend selection with arrow keys', () => { selectMode = !selectMode; selBtn.classList.toggle('on', selectMode); after(); }, 'txt');
    const cluster = [
      press('Tab', 'Tab', tabKey, 'txt wide'),
      press(icon('outdent', 18), 'Outdent', exec(cm.indentLess)),
      selBtn,
      press(icon('undo', 18), 'Undo', exec(cm.undo)),
      press(icon('redo', 18), 'Redo', exec(cm.redo)),
      repeat(icon('chevL', 18), 'Cursor left', move(cm.cursorCharLeft, cm.selectCharLeft)),
      repeat(icon('chevR', 18), 'Cursor right', move(cm.cursorCharRight, cm.selectCharRight)),
      repeat(icon('chevU', 18), 'Cursor up', move(cm.cursorLineUp, cm.selectLineUp)),
      repeat(icon('chevD', 18), 'Cursor down', move(cm.cursorLineDown, cm.selectLineDown)),
      press('Home', 'Line start', move(cm.cursorLineBoundaryBackward, cm.selectLineBoundaryBackward), 'txt'),
      press('End', 'Line end', move(cm.cursorLineBoundaryForward, cm.selectLineBoundaryForward), 'txt'),
      press('Line', 'Select line', exec(cm.selectLine), 'txt'),
      press('Expand', 'Expand selection', exec(cm.selectParentSyntax), 'txt'),
      press(icon('clipboard', 18), 'Paste', async () => {
        try { const t = await navigator.clipboard.readText(); if (t) v.dispatch(v.state.replaceSelection(t), { userEvent: 'input.paste', scrollIntoView: true }); }
        catch { toast('Paste with a long-press in the editor', 'error'); }
        after();
      }),
    ];
    const syms = ['{', '}', '(', ')', '[', ']', '<', '>', ';', ':', ',', '.', '"', "'", '`', '=', '/', '\\', '|', '&', '!', '?', '_', '-', '+', '*', '$', '#', '%', '@', '~', '^']
      .map((c) => press(c, 'Insert ' + c, insert(c), 'sym'));
    const hide = press(icon('kbdOff', 20), 'Hide keyboard', () => v.contentDOM.blur(), 'fixed');
    keysEl.replaceChildren(h('div', { class: 'ek-scroll' }, ...cluster, h('span', { class: 'ek-sep' }), ...syms), hide);
  }

  function watchKeyboard() { edView.dom.addEventListener('focusin', setFlag); edView.dom.addEventListener('focusout', () => setTimeout(setFlag, 50)); }

  /* ====================================================================== */
  function teardown2() {
    clearTimeout(autoTimer);
    stash();
    unsub();
    window.removeEventListener('resize', onWinResize);
    edView.destroy();
    cur.view = null;
  }
  teardownImpl = teardown2;
  return teardown;
}

let teardownImpl = null;
function teardown() {
  teardownImpl?.();
  teardownImpl = null;
  document.body.classList.remove('in-editor');
  cur.ctx?.fill(false);
}

/* ====================================================================== */
/* Tab creation (module level: used before a view exists)                 */
/* ====================================================================== */
function roExt(ro) { return [cm.EditorState.readOnly.of(!!ro), cm.EditorView.editable.of(!ro)]; }
function tabExt(tab) { return [cm.EditorState.tabSize.of(tab.indentUnit === '\t' ? 4 : tab.indentUnit.length), cm.indentUnit.of(tab.indentUnit)]; }

function lintExt(kind) {
  if (kind === 'json') return cm.linter(cm.jsonParseLinter(), { delay: 350 });
  if (kind === 'syntax') {
    return cm.linter((v) => {
      const out = [];
      const len = v.state.doc.length;
      cm.syntaxTree(v.state).iterate({
        enter: (n) => {
          if (out.length < 60 && n.type.isError) {
            out.push({ from: Math.min(n.from, len), to: Math.min(Math.max(n.to, n.from + 1), len), severity: 'error', message: 'Syntax error' });
            return false;
          }
        },
      });
      return out;
    }, { delay: 450 });
  }
  return [];
}

function extensions(tab, langInfo) {
  const { EditorView, EditorState, keymap } = cm;
  const p = prefs.get();
  return [
    C.ln.of(p.edLineNumbers ? [cm.lineNumbers(), cm.highlightActiveLineGutter(), cm.foldGutter()] : []),
    cm.history(),
    cm.drawSelection(),
    cm.dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    cm.indentOnInput(),
    cm.bracketMatching(),
    cm.closeBrackets(),
    cm.autocompletion({ icons: false, maxRenderedOptions: 40 }),
    cm.highlightActiveLine(),
    cm.highlightSelectionMatches(),
    cm.highlightSpecialChars(),
    cm.tooltips({ parent: document.body }),
    cm.search({ top: true, createPanel: (v) => cur.panelFactory(v) }),
    cm.lintGutter(),
    ...buildTheme(cm),
    C.lang.of(langInfo.support),
    C.lint.of(lintExt(langInfo.lint)),
    C.wrap.of(p.wrapEditor ? EditorView.lineWrapping : []),
    C.tab.of(tabExt(tab)),
    C.ro.of(roExt(tab.readOnly)),
    EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off', enterkeyhint: 'enter', 'aria-label': 'Code editor' }),
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => (cur.save(), true) },
      { key: 'Mod-Alt-s', preventDefault: true, run: () => (cur.saveAll(), true) },
      { key: 'Mod-p', preventDefault: true, run: () => (cur.quickOpen(), true) },
      { key: 'Mod-Shift-p', preventDefault: true, run: () => (cur.palette(), true) },
      { key: 'F1', preventDefault: true, run: () => (cur.palette(), true) },
      { key: 'Mod-f', preventDefault: true, run: () => (cur.find(false), true) },
      { key: 'Mod-h', preventDefault: true, run: () => (cur.find(true), true) },
      { key: 'Mod-g', preventDefault: true, run: () => (cur.gotoLine(), true) },
      { key: 'Mod-d', preventDefault: true, run: cm.selectNextOccurrence },
      { key: 'Escape', run: cm.closeSearchPanel },
      ...cm.closeBracketsKeymap, ...cm.defaultKeymap, ...cm.historyKeymap, ...cm.foldKeymap, ...cm.completionKeymap, ...cm.lintKeymap,
      cm.indentWithTab,
    ]),
    EditorView.updateListener.of((u) => cur.onUpdate(u)),
  ];
}

async function makeTab(file) {
  const raw = file.content;
  const eol = detectEol(raw);
  const norm = raw.replace(/\r\n/g, '\n');
  const indent = detectIndent(norm);
  const li = langFor(cm, file.path);
  const tab = {
    path: file.path, savedNorm: norm, savedEol: eol, eol, mtime: file.mtime, size: file.size, dirty: false, saving: false,
    lang: li.name, indentUnit: indent.unit, indentLabel: indent.label, readOnly: false, scrollTop: 0, state: null,
  };
  tab.state = cm.EditorState.create({ doc: norm, extensions: extensions(tab, li) });
  return tab;
}

/** Returns true, or an Error-like { message, kind } when the file can't be edited. */
async function openIntoSession(path) {
  let file;
  try { file = await filesApi.read(path); }
  catch (e) { return { message: e.message === 'File not found' ? 'This file no longer exists.' : 'Could not open ' + baseOf(path) + ': ' + e.message, kind: 'error' }; }
  if (!file.editable) return { message: 'No preview for this file type.', kind: 'binary', size: file.size };
  if (file.size > MAX_BYTES) return { message: baseOf(path) + ' is ' + fmtBytes(file.size) + ', too large to edit here.', kind: 'large', size: file.size };
  S.add(await makeTab(file));
  return true;
}

function unsupportedView(path, info, back) {
  return h('div', { class: 'ed-wrap' },
    h('div', { class: 'editor-head' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back', on: { click: back } }, icon('chevL', 22)),
      h('div', { class: 'grow' }, h('div', { class: 'nm' }, baseOf(path)), h('div', { class: 'pth' }, parentOf(path) || 'root'))),
    h('div', { class: 'preview-box' }, icon(info.kind === 'error' ? 'alert' : 'file', 40), h('p', {}, info.message),
      info.kind === 'error' ? null : h('button', { class: 'btn', on: { click: () => toast('Download is available once the backend is connected') } }, 'Download')));
}

export { teardown as cleanupEditor };
