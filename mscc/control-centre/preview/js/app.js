import { state, set, subscribe, prefs } from './store.js';
import { icon } from './icons.js';
import { h, $, toast, confirmDialog, actionSheet, spinner, errorState } from './ui.js';
import { systemApi, authApi } from './api.js';
import * as drafts from './editor/session.js';

const TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'files', label: 'Files', icon: 'folder' },
  { id: 'env', label: 'ENV', icon: 'env' },
  { id: 'logs', label: 'Logs', icon: 'logs' },
  { id: 'more', label: 'More', icon: 'more' },
];

const loaders = {
  home: () => import('./pages/home.js'),
  files: () => import('./pages/files.js'),
  env: () => import('./pages/env.js'),
  logs: () => import('./pages/logs.js'),
  more: () => import('./pages/more.js'),
};

const view = $('#view');
const tabbar = $('#tabbar');
let cleanup = null;
let currentHash = '';
let ignoreNext = false;
let navToken = 0;
let authReady = false;

/* ---------- Routing ---------- */
function parse(hash) {
  const raw = (hash || '').replace(/^#\/?/, '');
  const [pathPart, query = ''] = raw.split('?');
  const segs = pathPart.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(query));
  const tab = TABS.some((t) => t.id === segs[0]) ? segs[0] : 'home';
  return { tab, sub: segs[1] || '', params };
}

export function go(hash) {
  location.hash = hash;
}

async function route(hash) {
  if (!authReady) return;
  const my = ++navToken;
  const { tab, sub, params } = parse(hash);
  currentHash = hash || '#/home';

  cleanup?.();
  cleanup = null;
  state.guard = null;
  view.replaceChildren(spinner());
  view.classList.remove('fill');
  renderTabs(tab);

  try {
    const mod = await loaders[tab]();
    if (my !== navToken) return;
    view.replaceChildren();
    const ctx = {
      sub, params, go,
      fill: (on = true) => view.classList.toggle('fill', on),
    };
    const result = await mod.mount(view, ctx);
    if (my !== navToken) {
      result?.();
      return;
    }
    cleanup = typeof result === 'function' ? result : null;
    view.scrollTop = 0;
    view.focus({ preventScroll: true });
  } catch (err) {
    if (my !== navToken) return;
    view.replaceChildren(errorState(
      state.online ? 'This page could not be loaded.' : 'This page is not available offline yet.',
      () => route(currentHash)
    ));
    console.error(err);
  }
}

window.addEventListener('hashchange', async () => {
  if (ignoreNext) {
    ignoreNext = false;
    return;
  }
  const target = location.hash;
  if (state.guard?.isDirty()) {
    // Put the user back where they were, then ask.
    ignoreNext = true;
    location.hash = currentHash;
    const leave = await confirmDialog({
      title: 'Discard unsaved changes?',
      body: state.guard.message || 'You have changes that have not been saved.',
      confirm: 'Discard',
      danger: true,
      cancel: 'Keep editing',
    });
    if (!leave) return;
    state.guard = null;
    ignoreNext = true;
    location.hash = target;
    await Promise.resolve();
    route(target);
    return;
  }
  route(target);
});

window.addEventListener('beforeunload', (e) => {
  if (state.guard?.isDirty() || drafts.dirtyCount() > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ---------- Tab bar ---------- */
function renderTabs(active) {
  tabbar.replaceChildren(
    ...TABS.map((t) =>
      h('button', {
        class: 'tab' + (t.id === active ? ' on' : ''),
        'aria-current': t.id === active ? 'page' : null,
        on: { click: () => {
          if (t.id === 'files') go('#/files' + (state.filesPath ? '?path=' + encodeURIComponent(state.filesPath) : ''));
          else go('#/' + t.id);
        } },
      },
      icon(t.icon, 22),
      h('span', {}, t.label),
      t.id === 'env' && state.restartRequired ? h('i', { class: 'badge', title: 'Restart required' }) : null)
    )
  );
}

/* ---------- Header ---------- */
const dot = $('#statusDot');
const menuBtn = $('#menuBtn');
menuBtn.append(icon('dotsH', 22));

function paintStatus() {
  const s = !state.online ? 'offline' : state.service;
  dot.className = 'dot ' + s;
  const label = !state.online ? 'Control Centre offline' : { online: 'Service online', restarting: 'Service restarting', offline: 'Service offline' }[state.service];
  dot.setAttribute('aria-label', label);
  dot.title = label;
}

menuBtn.addEventListener('click', () => {
  const items = [
    { label: 'Refresh page', icon: 'refresh', onSelect: () => route(currentHash) },
  ];
  if (state.installEvent) items.push({ label: 'Install app', icon: 'phone', onSelect: installApp });
  if (state.restartRequired) items.push({ label: 'Restart required, open Home', icon: 'power', onSelect: () => go('#/home') });
  items.push({ label: 'About MSCC', icon: 'info', onSelect: () => go('#/more/about') });
  items.push('sep', { label: 'Sign out', icon: 'lock', danger: true, onSelect: signOut });
  actionSheet(null, items);
});

async function installApp() {
  const ev = state.installEvent;
  if (!ev) return;
  ev.prompt();
  await ev.userChoice;
  set({ installEvent: null });
}

/* ---------- Banner: offline / restart required / update ready ---------- */
const banner = $('#banner');
let updateWorker = null;
function paintBanner() {
  banner.hidden = true;
  banner.className = 'banner';
  banner.replaceChildren();
  if (updateWorker) {
    banner.hidden = false;
    banner.append(
      h('span', {}, 'A new version of the app is ready.'),
      h('button', { class: 'btn primary', on: { click: applyUpdate } }, 'Reload')
    );
  } else if (!state.online) {
    banner.hidden = false;
    banner.classList.add('warn');
    banner.append(icon('wifiOff', 16), h('span', {}, 'You are offline. Showing the app only; live data and actions are unavailable.'));
  } else if (state.restartRequired) {
    banner.hidden = false;
    banner.classList.add('warn', 'restart');
    banner.append(icon('alert', 16), h('span', {}, 'Restart required to apply changes.'),
      h('button', { class: 'btn', on: { click: () => go('#/home') } }, 'Open Home'));
  }
}

async function applyUpdate() {
  if (state.guard?.isDirty() || drafts.dirtyCount() > 0) {
    const ok = await confirmDialog({ title: 'Reload now?', body: 'Unsaved changes will be lost. Save first, or reload later.', confirm: 'Reload anyway', danger: true, cancel: 'Not yet' });
    if (!ok) return;
  }
  state.guard = null;
  drafts.tabs.length = 0;
  updateWorker?.postMessage({ type: 'SKIP_WAITING' });
}

subscribe(() => {
  paintStatus();
  paintBanner();
  renderTabs(parse(currentHash).tab);
});

window.addEventListener('online', () => {
  set({ online: true });
  toast('Back online', 'success');
});
window.addEventListener('offline', () => set({ online: false }));
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  set({ installEvent: e });
});
window.addEventListener('appinstalled', () => set({ installEvent: null, standalone: true }));

/* ---------- Keyboard handling (Android) ---------- */
// Chrome on Android resizes the layout viewport when the keyboard opens (interactive-widget=resizes-content),
// so detect it by comparing against the tallest height seen at this width.
let baseH = window.innerHeight;
let lastW = window.innerWidth;
function checkKeyboard() {
  if (window.innerWidth !== lastW) { lastW = window.innerWidth; baseH = window.innerHeight; }
  baseH = Math.max(baseH, window.innerHeight);
  const vv = window.visualViewport;
  const open = baseH - window.innerHeight > 140 || (vv && window.innerHeight - vv.height > 140);
  document.body.classList.toggle('kbd-open', !!open);
}
window.addEventListener('resize', checkKeyboard);
window.visualViewport?.addEventListener('resize', checkKeyboard);
document.addEventListener('focusin', (e) => {
  if (e.target.matches('input, textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
});

// The editor changes the hash without a hashchange event; keep the router's idea of "where we are" in sync.
window.addEventListener('mscc:hash', (e) => { currentHash = e.detail; });

/* ---------- Preferences ---------- */
export function applyPrefs() {
  document.body.classList.toggle('large-text', !!prefs.get().largeText);
}
applyPrefs();

/* ---------- Service worker ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const watch = (w) => {
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          updateWorker = w;
          paintBanner();
        }
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) {
      updateWorker = reg.waiting;
      paintBanner();
    }
    reg.addEventListener('updatefound', () => watch(reg.installing));
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}

/* ---------- Service status polling ---------- */
async function pollStatus() {
  if (!authReady || !state.online) return;
  try {
    const s = await systemApi.status();
    if (s.status !== state.service) set({ service: s.status });
  } catch {
    set({ service: 'offline' });
  }
}
setInterval(pollStatus, 15000);

/* ---------- Authentication and boot ---------- */
const loginPanel = $('#loginPanel');
const loginForm = $('#loginForm');
const loginPassword = $('#loginPassword');
const loginError = $('#loginError');
const loginSubmit = $('#loginSubmit');

function showLogin(message = '') {
  authReady = false;
  loginPanel.hidden = false;
  $('#app').hidden = true;
  loginError.textContent = message;
  loginPassword.value = '';
  loginPassword.focus({ preventScroll: true });
}

async function showControlCentre() {
  authReady = true;
  loginPanel.hidden = true;
  $('#app').hidden = false;
  if (!location.hash) history.replaceState(null, '', '#/home');
  await route(location.hash || '#/home');
  await pollStatus();
}

async function signOut() {
  try {
    await authApi.logout();
    showLogin('You have been signed out.');
  } catch (error) {
    showLogin(error.message || 'Your session has ended. Sign in again.');
  }
}

window.addEventListener('mscc:auth-required', () => {
  showLogin('Your session has expired. Sign in again.');
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginSubmit.disabled = true;
  loginSubmit.textContent = 'Unlocking…';
  loginError.textContent = '';
  try {
    await authApi.login(loginPassword.value);
    await showControlCentre();
  } catch (error) {
    loginError.textContent = error.message || 'Sign-in failed.';
  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Unlock';
  }
});

paintStatus();
paintBanner();
showLogin();
(async () => {
  try {
    const session = await authApi.session();
    if (session.authenticated) await showControlCentre();
  } catch (error) {
    showLogin(error.message || 'Could not reach the MSCC server.');
  }
})();
