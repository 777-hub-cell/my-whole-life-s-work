// Live MSCC Control Centre API adapter.
// This PWA is served by the MSCC server itself so authentication cookies,
// same-origin checks and CSRF protection remain on one origin.

const API = '/api/control-centre';
let csrfToken = '';

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const verb = method.toUpperCase();
  const h = { accept: 'application/json', ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(verb) && csrfToken) h['x-csrf-token'] = csrfToken;
  const response = await fetch(API + path, {
    method: verb,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = {};
  try { payload = await response.json(); } catch { /* server returned a non-JSON response */ }
  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('mscc:auth-required'));
  }
  if (!response.ok || payload.ok === false) {
    const message = payload?.error?.message || payload?.error || `Request failed (${response.status})`;
    throw new Error(String(message));
  }
  if (payload?.data !== undefined) return payload.data;
  return payload;
}

const get = (path) => request(path);
const post = (path, body = {}) => request(path, { method: 'POST', body });
const put = (path, body = {}) => request(path, { method: 'PUT', body });
const encodedPath = (path) => '/' + String(path || '').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
const cleanPath = (path = '') => String(path).replace(/^\/+|\/+$/g, '');

export const authApi = {
  async session() {
    const data = await get('/auth/session');
    csrfToken = data.csrfToken || '';
    return { authenticated: data.authenticated === true };
  },
  async login(password) {
    if (!csrfToken) await this.session();
    const data = await post('/auth/login', { password });
    csrfToken = data.csrfToken || '';
    if (!data.authenticated) throw new Error('Sign-in was not accepted. Refresh and try again.');
    return true;
  },
  async logout() {
    await post('/auth/logout');
    csrfToken = '';
  },
};

/* ---------- Files ----------
 * Release-managed source is readable but intentionally read-only. The current
 * server API allows write/create/rename/delete only inside custom-commands.
 */
let treeCache = null;
async function getTree(force = false) {
  if (!treeCache || force) treeCache = await get('/files/tree');
  return treeCache;
}
function flatten(node, out = []) {
  for (const child of node?.children || []) {
    out.push({
      path: cleanPath(child.path),
      name: child.name,
      type: child.type === 'folder' ? 'dir' : 'file',
      size: Number(child.size) || 0,
      mtime: child.modified ? Date.parse(child.modified) || 0 : 0,
    });
    if (child.type === 'folder') flatten(child, out);
  }
  return out;
}
function findNode(node, path) {
  const target = cleanPath(path);
  if (!target) return node;
  const parts = target.split('/');
  let current = node;
  for (const part of parts) {
    current = (current?.children || []).find((item) => item.name === part);
    if (!current) return null;
  }
  return current;
}
function inScope(path) {
  const p = cleanPath(path);
  return p === 'custom-commands' || p.startsWith('custom-commands/');
}

export const filesApi = {
  async list(path = '') {
    const tree = await getTree();
    const node = findNode(tree, path);
    if (!node || node.type !== 'folder') throw new Error('Folder not found');
    return (node.children || []).map((item) => ({
      path: cleanPath(item.path), name: item.name,
      type: item.type === 'folder' ? 'dir' : 'file',
      size: Number(item.size) || 0,
      mtime: item.modified ? Date.parse(item.modified) || 0 : 0,
    }));
  },
  async search(q) {
    const tree = await getTree();
    const needle = String(q || '').toLowerCase();
    return flatten(tree).filter((item) => item.name.toLowerCase().includes(needle) || item.path.toLowerCase().includes(needle)).slice(0, 100);
  },
  async read(path) {
    const data = await get('/files/preview?path=' + encodeURIComponent(encodedPath(path)));
    return {
      path: cleanPath(data.path), content: data.content,
      editable: data.readOnly !== true,
      size: Number(data.size) || 0,
      mtime: data.modified ? Date.parse(data.modified) || 0 : 0,
      language: data.language,
    };
  },
  async write(path, content, expectedMtime) {
    if (!inScope(path)) throw new Error('Release-managed MSCC source is read-only. Only custom commands can be edited here.');
    const data = await put('/files/content', { path: encodedPath(path), content: String(content) });
    treeCache = null;
    return { size: data.size, mtime: data.modified ? Date.parse(data.modified) : Date.now() };
  },
  async create(dirPath, name, type) {
    if (!inScope(dirPath)) throw new Error('Create files and folders inside custom-commands only.');
    const data = await post('/files', { parentPath: encodedPath(dirPath), name, type: type === 'dir' ? 'folder' : 'file' });
    treeCache = null;
    return cleanPath(data.path);
  },
  async upload() {
    throw new Error('Direct file uploads are not enabled by the current MSCC server API.');
  },
  async rename(path, newName) {
    if (!inScope(path)) throw new Error('Release-managed MSCC source is read-only.');
    const data = await post('/files/rename', { path: encodedPath(path), newName });
    treeCache = null;
    return cleanPath(data.path);
  },
  async move() { throw new Error('Move is not enabled by the current MSCC server API.'); },
  async duplicate() { throw new Error('Duplicate is not enabled by the current MSCC server API.'); },
  async remove(paths) {
    const list = (Array.isArray(paths) ? paths : [paths]).map(cleanPath);
    if (!list.length || list.some((p) => !inScope(p))) throw new Error('Only custom commands can be deleted here.');
    await post('/files/delete', { paths: list.map(encodedPath) });
    treeCache = null;
  },
  async folders() {
    const tree = await getTree();
    return ['', ...flattenFolders(tree)];
  },
  async exportAll(paths = null, base = '') {
    const tree = await getTree();
    const all = flatten(tree).filter((item) => item.type === 'file');
    const wanted = paths && paths.map(cleanPath);
    const selected = all.filter((item) => !wanted || wanted.some((w) => item.path === w || item.path.startsWith(w + '/')));
    const entries = [];
    for (const item of selected) {
      const file = await this.read(item.path);
      if (typeof file.content !== 'string') continue;
      const name = base && item.path.startsWith(cleanPath(base) + '/') ? item.path.slice(cleanPath(base).length + 1) : item.path;
      entries.push({ name, data: file.content, mtime: file.mtime });
    }
    return entries;
  },
};
function flattenFolders(node, out = []) {
  for (const child of node?.children || []) {
    if (child.type === 'folder') {
      out.push(cleanPath(child.path));
      flattenFolders(child, out);
    }
  }
  return out;
}

/* ---------- Environment ---------- */
const SENSITIVE = /(KEY|TOKEN|SECRET|PASS|PWD|AUTH|COOKIE|SESSION|PRIVATE|CREDENTIAL|PHONE|NUMBER|JID)/i;
export const envApi = {
  async list() {
    const rows = await get('/env');
    return rows.map((row) => ({
      key: row.key,
      sensitive: row.isSecret === true,
      value: row.isSecret ? null : (row.value ?? ''),
      isSet: row.configured === true,
      editable: row.editable === true,
      applyMode: row.applyMode || 'read-only',
      requiresRestart: row.requiresRestart === true,
    }));
  },
  async reveal() {
    throw new Error('Secrets are write-only. MSCC never sends stored secret values to the browser.');
  },
  async save(changes) {
    for (const change of changes) {
      if (change.isNew || change.remove) throw new Error('Only pre-approved environment settings can be edited. Adding and removing variables is disabled.');
      if (!/^[A-Z_][A-Z0-9_]*$/.test(change.key)) throw new Error('Invalid environment variable name.');
      const rows = await get('/env');
      const current = rows.find((row) => row.key === change.key);
      if (!current?.editable) throw new Error(`${change.key} is read-only in this MSCC release.`);
      if (typeof change.value !== 'string') throw new Error(`Enter a new value for ${change.key}.`);
      await put('/env/' + encodeURIComponent(change.key), { value: change.value });
    }
    return { restartRequired: changes.some((change) => change.applyMode !== 'immediate') || changes.length > 0 };
  },
  isSensitiveName: (key) => SENSITIVE.test(key),
};

/* ---------- Logs ---------- */
function toLog(item) {
  const level = item.level === 'ERROR' ? 'error' : item.level === 'WARN' ? 'warn' : 'info';
  return { id: item.id || `${item.ts}-${item.message}`, ts: item.ts ? (Date.parse(item.ts) || Number(item.ts)) : Date.now(), level, message: item.message || item.title || 'Activity', detail: item.detail || item.source || '' };
}
export const logsApi = {
  async list({ level = 'all', q = '' } = {}) {
    const severity = level === 'warn' ? 'warning' : level;
    const data = await get('/server/logs?limit=100&severity=' + encodeURIComponent(severity));
    const needle = String(q || '').toLowerCase();
    return (data.items || []).map(toLog).filter((item) => (level === 'all' || item.level === level) && (!needle || `${item.message} ${item.detail}`.toLowerCase().includes(needle)));
  },
  async clear() { throw new Error('The current MSCC API does not support clearing the activity history.'); },
  subscribe(callback) {
    let stopped = false;
    let busy = false;
    const timer = setInterval(async () => {
      if (stopped || busy || document.hidden) return;
      busy = true;
      try { await this.list({}); if (!stopped) callback(); }
      catch { /* the page displays its last confirmed data */ }
      finally { busy = false; }
    }, 12000);
    return () => { stopped = true; clearInterval(timer); };
  },
  async exportText() {
    const data = await get('/server/logs?limit=100&severity=all');
    return (data.items || []).slice().reverse().map((row) => `${new Date(row.ts).toISOString()} ${row.level} ${row.message}${row.detail ? ' | ' + row.detail.replace(/\n/g, ' ') : ''}`).join('\n');
  },
};

/* ---------- System ---------- */
const jobs = new Map();
export const systemApi = {
  async status() {
    const data = await get('/health');
    return { status: data.adapter === 'live' ? 'online' : 'offline', restartedAt: Date.now() - (Number(data.uptimeSeconds) || 0) * 1000 };
  },
  async info() {
    const [config, metrics, overview] = await Promise.all([get('/server/config'), get('/system/metrics'), get('/overview')]);
    const mem = metrics.process || {};
    const runtime = metrics.runtime || {};
    return {
      version: config.application?.version || 'unknown',
      available: null,
      updateSupported: false,
      uptimeMs: (Number(mem.uptimeSeconds) || 0) * 1000,
      runtime: runtime.node ? `${runtime.node} · ${runtime.os || 'Linux'}` : 'Runtime unavailable',
      platform: runtime.host ? `${runtime.host} · ${runtime.arch || ''}` : 'Platform unavailable',
      memory: mem.rssMb != null ? `${mem.rssMb} MB RSS · ${mem.heapMb ?? '—'} MB heap` : 'Not reported',
      disk: 'Not reported by this server API',
      lastUpdate: null,
      status: overview.bot?.status || 'unknown',
    };
  },
  async startJob(kind) {
    if (kind === 'update') throw new Error('The secure GitHub updater and rollback workflow have not been installed yet.');
    if (kind === 'restart') {
      const result = await post('/service/restart');
      const id = `restart-${Date.now()}`;
      jobs.set(id, { id, kind, steps: ['Restart request accepted by MSCC'], index: 1, state: 'done', result: result.message || 'Restart requested. Reconnect after the service returns.' });
      return id;
    }
    if (kind === 'repair') {
      const result = await post('/diagnostics/run');
      const checks = result.checks || [];
      const allOk = checks.every((check) => check.status === 'pass');
      const id = `diagnostics-${Date.now()}`;
      jobs.set(id, {
        id, kind, steps: checks.map((check) => `${check.label}: ${check.status}`),
        index: checks.length, state: 'done',
        result: (allOk ? 'Diagnostics completed. ' : 'Diagnostics completed with findings. ') + checks.map((c) => `${c.label}: ${c.detail}`).join(' · '),
      });
      return id;
    }
    throw new Error('Unknown system action.');
  },
  async pollJob(id) {
    const job = jobs.get(id);
    if (!job) throw new Error('Job not found');
    return { ...job };
  },
  async history() { return []; },
};

/* ---------- Not yet provided by the current MSCC server API ---------- */
export const backupsApi = {
  async list() { return []; },
  async create() { throw new Error('Server-side backups have not been wired into this MSCC release.'); },
  async download() { throw new Error('Server-side backups have not been wired into this MSCC release.'); },
  async restore() { throw new Error('Backup restore has not been wired into this MSCC release.'); },
  async remove() { throw new Error('Backup deletion has not been wired into this MSCC release.'); },
};
export const securityApi = {
  async sessions() { return [{ id: 'current', device: 'This browser', ip: 'Not disclosed', lastSeen: Date.now(), current: true }]; },
  async revoke() { throw new Error('Remote session revocation is not supported by the current server API.'); },
  async revokeOthers() { throw new Error('Remote session revocation is not supported by the current server API.'); },
};
export const githubApi = {
  async get() {
    const info = await systemApi.info();
    return { repo: '777-hub-cell/my-whole-life-s-work', branch: 'mscc-azure', credentialSet: false, connected: false, installed: info.version, available: null };
  },
  async save() { throw new Error('GitHub updater settings are not installed. No token has been saved.'); },
  async test() { throw new Error('GitHub updater connection test is not available yet.'); },
};
