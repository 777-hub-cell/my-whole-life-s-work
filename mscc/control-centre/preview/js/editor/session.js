// Open-file session for the editor. Lives in memory only: unsaved drafts are never written to
// localStorage, caches or the network, because files can contain credentials.
// This module has no CodeMirror dependency so Files and Home can query it without loading the editor.

export const tabs = []; // { path, saved, savedLen, mtime, size, dirty, state, scrollTop, lang, eol, indent, readOnly }
let activePath = null;
const listeners = new Set();

export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const notify = () => listeners.forEach((fn) => fn());

export const find = (path) => tabs.find((t) => t.path === path);
export const active = () => find(activePath) || null;
export const setActive = (path) => { activePath = path; notify(); };

export function add(tab) {
  tabs.push(tab);
  notify();
  return tab;
}

export function close(path) {
  const i = tabs.findIndex((t) => t.path === path);
  if (i < 0) return null;
  tabs.splice(i, 1);
  if (activePath === path) activePath = (tabs[i] || tabs[i - 1] || {}).path || null;
  notify();
  return activePath;
}

export const dirtyTabs = () => tabs.filter((t) => t.dirty);
export const dirtyCount = () => dirtyTabs().length;
export const isDirtyPath = (p) => tabs.some((t) => t.dirty && (t.path === p || t.path.startsWith(p + '/')));
export const dirtyUnder = (p) => tabs.filter((t) => t.dirty && (t.path === p || t.path.startsWith(p + '/')));

/** A file or folder was renamed/moved on the server: keep open tabs pointing at the right path. */
export function remap(from, to) {
  for (const t of tabs) {
    if (t.path === from || t.path.startsWith(from + '/')) {
      const np = to + t.path.slice(from.length);
      if (activePath === t.path) activePath = np;
      t.path = np;
    }
  }
  notify();
}

/** A file or folder was deleted: drop its tabs. */
export function dropUnder(p) {
  for (let i = tabs.length - 1; i >= 0; i--) {
    if (tabs[i].path === p || tabs[i].path.startsWith(p + '/')) {
      if (activePath === tabs[i].path) activePath = null;
      tabs.splice(i, 1);
    }
  }
  if (!activePath && tabs.length) activePath = tabs[tabs.length - 1].path;
  notify();
}

// Recently opened files, for Quick Open. Paths only.
export const recent = [];
export function touchRecent(path) {
  const i = recent.indexOf(path);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(path);
  if (recent.length > 12) recent.pop();
}
