const listeners = new Set();

export const state = {
  online: navigator.onLine,
  service: 'online', // online | restarting | offline
  restartRequired: false,
  guard: null, // { isDirty(): boolean, message: string } set by pages with unsaved work
  filesPath: '',
  installEvent: null,
  standalone:
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
};

export function set(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Small, non-sensitive UI preferences only. Never store credentials or API data here.
const PREF_KEY = 'mscc.prefs.v1';
const defaults = {
  liveLogs: true, wrapEditor: true, largeText: false, lockOnHide: false,
  edFont: 14, edLineNumbers: true, edAutoSave: false, edKeys: true, edMinimapHint: false,
};

export const prefs = {
  get() {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') };
    } catch {
      return { ...defaults };
    }
  },
  set(patch) {
    const next = { ...prefs.get(), ...patch };
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: preferences simply don't persist */
    }
    return next;
  },
};
