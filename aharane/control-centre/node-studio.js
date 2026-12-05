/* Aharane Node Studio: browse, build, test, publish, version and update WhatsApp automation nodes.
 * Self-contained module mounted by web-workspace.js. All code is stored and executed server-side in the
 * sandbox; this file only edits text and calls administrator APIs. It never evaluates node source. */
(function () {
  'use strict';
  if (window.AharaneNodeStudio) return;
  const TYPES = ['string', 'number', 'boolean', 'list', 'json', 'any', 'message', 'mediaRef', 'savedRef'];
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = {
    tab: 'nodes', data: null, loading: false, error: '', message: '', busy: false, search: '', category: 'All',
    ed: null, test: null, revisions: [], provider: null, updates: null, preview: null, packDraft: '', packCheck: null, ctx: null,
  };

  // ---- syntax highlighting (display only; the textarea stays the source of truth) ----
  const KEYWORDS = /^(export|async|function|await|return|const|let|var|if|else|for|while|of|in|new|try|catch|throw|typeof|null|undefined|true|false|break|continue|switch|case|default)$/;
  function highlight(code) {
    const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      const t = m[0];
      if (m[1]) out += '<span class="ns-c">' + esc(t) + '</span>';
      else if (m[2]) out += '<span class="ns-s">' + esc(t) + '</span>';
      else if (m[3]) out += '<span class="ns-n">' + esc(t) + '</span>';
      else if (KEYWORDS.test(t)) out += '<span class="ns-k">' + esc(t) + '</span>';
      else if (/^(context|input|inputs)$/.test(t)) out += '<span class="ns-v">' + esc(t) + '</span>';
      else out += esc(t);
      last = m.index + t.length;
    }
    return out + esc(code.slice(last)) + '\n';
  }

  const NEW_CODE = "export async function execute(input, context) {\n  // Read the event that triggered this workflow, then use brokered capabilities.\n  const quoted = await context.message.quoted();\n  if (!quoted.found) return { result: 'This message is not a reply.' };\n  return { result: 'Quoted text: ' + quoted.message.text };\n}\n";
  const blankEditor = () => ({
    isNew: true, kind: 'code', id: '', name: '', version: 1, category: 'My nodes', description: '', inputs: '', outputs: 'result:string',
    permissions: ['message.read'], hosts: '', config: '[]', code: NEW_CODE, recipe: JSON.stringify({ steps: [{ id: 'q', capability: 'message.getQuoted', args: {} }], outputs: { result: '{{q.message.text}}' } }, null, 2),
    entryPoint: 'execute', expectedRevision: null, expectedVersion: null, timeoutMs: 10000, minProvider: 1,
  });
  const portText = ports => (ports || []).map(p => p.id + ':' + p.type).join(', ');
  function parsePorts(text, label) {
    const seen = new Set();
    return String(text || '').split(/[,\n]+/).map(s => s.trim()).filter(Boolean).map(item => {
      const [id, type] = item.split(':').map(s => s.trim());
      if (!/^[a-z][A-Za-z0-9_]{0,31}$/.test(id || '')) throw new Error(label + ' port "' + item + '" needs an ID like query:string.');
      if (!TYPES.includes(type)) throw new Error(label + ' port "' + id + '" has unknown type "' + type + '". Use: ' + TYPES.join(', ') + '.');
      if (seen.has(id)) throw new Error('Duplicate ' + label + ' port: ' + id);
      seen.add(id); return { id, type };
    });
  }
  function manifestFrom(ed) {
    const inputs = parsePorts(ed.inputs, 'Input'), outputs = parsePorts(ed.outputs, 'Output');
    if (!ed.id || !ed.name) throw new Error('Enter a node name and ID.');
    if (!outputs.length) throw new Error('A node needs at least one output.');
    let configSchema; try { configSchema = JSON.parse(ed.config || '[]'); } catch { throw new Error('Config fields must be valid JSON (a list).'); }
    const permissions = [...new Set(ed.permissions)];
    const allowedHosts = String(ed.hosts || '').split(/[,\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
    if (allowedHosts.length && !permissions.includes('network.fetch')) permissions.push('network.fetch');
    const manifest = { id: ed.id, name: ed.name, version: Number(ed.version), entryPoint: ed.kind === 'recipe' ? 'run' : ed.entryPoint, kind: ed.kind, category: ed.category || 'My nodes',
      description: ed.description, inputs, outputs, permissions, allowedHosts, timeoutMs: Number(ed.timeoutMs) || 10000, maxResults: 10, configSchema, minProvider: Number(ed.minProvider) || 1 };
    if (ed.kind === 'recipe') { try { manifest.recipe = JSON.parse(ed.recipe); } catch { throw new Error('The recipe must be valid JSON.'); } }
    return manifest;
  }
  function editorFrom(engine) {
    const m = engine.manifest;
    return { isNew: false, kind: m.kind || 'code', id: m.id, name: m.name, version: m.version, category: m.category || 'My nodes', description: m.description || '', inputs: portText(m.inputs), outputs: portText(m.outputs),
      permissions: m.permissions.filter(p => p !== 'network.fetch').concat(m.permissions.includes('network.fetch') ? ['network.fetch'] : []), hosts: (m.allowedHosts || []).join(', '), config: JSON.stringify(m.configSchema || [], null, 2),
      code: engine.code, recipe: JSON.stringify(m.recipe || { steps: [], outputs: {} }, null, 2), entryPoint: m.entryPoint === 'run' ? 'run' : 'execute', expectedRevision: engine.revision, expectedVersion: m.version, timeoutMs: m.timeoutMs, minProvider: m.minProvider || 1 };
  }

  // ---- rendering ----
  const tabs = [['nodes', 'Nodes'], ['editor', 'Developer'], ['packs', 'Packs'], ['updates', 'Updates'], ['provider', 'Provider'], ['docs', 'SDK']];
  function render() {
    const head = '<header class="wb-topbar"><button type="button" class="wb-back" data-ns-back><span>‹</span> Engine library</button><div class="wb-brand"><small>WHATSAPP AUTOMATION</small><h1>Node Studio</h1></div><div class="wb-top-actions"><button type="button" class="wb-action secondary" data-ns-reload ' + (S.busy ? 'disabled' : '') + '>Reload</button><button type="button" class="wb-action primary" data-ns-new>＋ New node</button></div></header>';
    const nav = '<nav class="ns-tabs" role="tablist">' + tabs.map(([id, label]) => '<button type="button" role="tab" aria-selected="' + (S.tab === id) + '" class="' + (S.tab === id ? 'on' : '') + '" data-ns-tab="' + id + '">' + label + '</button>').join('') + '</nav>';
    const note = S.error ? '<p class="ns-note err" role="alert">' + esc(S.error) + '</p>' : S.message ? '<p class="ns-note" role="status">' + esc(S.message) + '</p>' : '';
    let body = '<p class="ns-note">Loading…</p>';
    if (S.data) body = ({ nodes: renderNodes, editor: renderEditor, packs: renderPacks, updates: renderUpdates, provider: renderProvider, docs: renderDocs })[S.tab]();
    return head + '<div class="ns-wrap">' + nav + note + body + '</div>';
  }
  function renderNodes() {
    const d = S.data, q = S.search.toLowerCase();
    const cats = ['All', ...d.categories];
    const rows = d.engines.filter(e => (S.category === 'All' || (e.category || 'Engine') === S.category) && (!q || (e.name + ' ' + e.id + ' ' + (e.description || '')).toLowerCase().includes(q)));
    const builtin = d.library.filter(g => S.category === 'All' || g.category === S.category).flatMap(g => g.nodes.filter(n => !n.type.startsWith('engine.') && (!q || (n.name + ' ' + n.type).toLowerCase().includes(q))).map(n => ({ ...n, category: g.category })));
    return '<div class="ns-bar"><input class="ns-search" data-ns-search value="' + esc(S.search) + '" placeholder="Search nodes" aria-label="Search nodes"><select data-ns-category aria-label="Category">' + cats.map(c => '<option' + (c === S.category ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></div>' +
      '<h2 class="ns-h">Custom nodes <span>' + rows.length + '</span></h2>' + (rows.length ? '<div class="ns-grid">' + rows.map(nodeCard).join('') + '</div>' : '<p class="ns-empty">No custom nodes match. Create one with “New node”, or install a pack.</p>') +
      '<h2 class="ns-h">Built-in nodes <span>' + builtin.length + '</span></h2><div class="ns-grid">' + builtin.map(n => '<article class="ns-card slim"><b>' + esc(n.name) + '</b><small>' + esc(n.category) + ' · ' + esc(n.type) + '</small></article>').join('') + '</div>';
  }
  function nodeCard(e) {
    const flags = [e.kind === 'recipe' ? 'recipe' : 'code', 'v' + e.version, e.pack ? 'pack ' + e.pack.id : 'local', e.enabled ? '' : 'disabled'].filter(Boolean);
    return '<article class="ns-card' + (e.enabled ? '' : ' off') + '"><b>' + esc(e.name) + '</b><small>' + esc(e.category || 'Engine') + ' · ' + esc(e.id) + '</small><p>' + esc(e.description || 'No description.') + '</p><div class="ns-tags">' + flags.map(f => '<span>' + esc(f) + '</span>').join('') + (e.usedBy.length ? '<span>used in ' + e.usedBy.length + '</span>' : '') + '</div>' +
      '<div class="ns-row"><button class="wb-action secondary" data-ns-open="' + esc(e.id) + '">Open</button><button class="wb-action secondary" data-ns-toggle="' + esc(e.id) + '" data-on="' + (e.enabled ? 1 : 0) + '">' + (e.enabled ? 'Disable' : 'Enable') + '</button></div></article>';
  }
  function renderEditor() {
    const ed = S.ed || (S.ed = blankEditor()), d = S.data;
    const perms = d.permissions.map(p => '<label class="ns-chk"><input type="checkbox" data-ns-perm="' + esc(p) + '" ' + (ed.permissions.includes(p) ? 'checked' : '') + '> ' + esc(p) + '</label>').join('');
    const f = (id, label, value, extra = '') => '<label class="wb-config-field"><span>' + label + '</span><input data-ns-f="' + id + '" value="' + esc(value) + '" ' + extra + '></label>';
    return '<section class="ns-editor"><div class="ns-grid2">' + f('name', 'Node name', ed.name, 'maxlength="80"') + f('id', 'Node ID', ed.id, ed.isNew ? 'maxlength="48" placeholder="my_node"' : 'disabled') + f('version', 'Version', ed.version, 'inputmode="numeric"') + f('category', 'Category (new names create a category)', ed.category, 'maxlength="40"') +
      '<label class="wb-config-field"><span>Type</span><select data-ns-f="kind"><option value="code"' + (ed.kind === 'code' ? ' selected' : '') + '>JavaScript (SDK)</option><option value="recipe"' + (ed.kind === 'recipe' ? ' selected' : '') + '>No-code recipe</option></select></label>' + f('hosts', 'Approved HTTPS hosts', ed.hosts) +
      f('inputs', 'Inputs · id:type', ed.inputs, 'placeholder="message:message, limit:number"') + f('outputs', 'Outputs · id:type', ed.outputs) + '</div>' +
      '<label class="wb-config-field"><span>Description</span><input data-ns-f="description" value="' + esc(ed.description) + '" maxlength="200"></label>' +
      '<fieldset class="ns-perms"><legend>Capability permissions (explicitly granted per node)</legend>' + perms + '</fieldset>' +
      '<label class="wb-config-field"><span>Config fields (JSON list: id, label, type, default)</span><textarea data-ns-f="config" rows="4" spellcheck="false">' + esc(ed.config) + '</textarea></label>' +
      (ed.kind === 'recipe'
        ? '<label class="wb-config-field"><span>Recipe (steps call capabilities; use {{step.field}} templates)</span><textarea data-ns-f="recipe" rows="14" spellcheck="false">' + esc(ed.recipe) + '</textarea></label><p class="ns-note">Available capabilities: ' + esc(d.capabilities.map(c => c.id).join(', ')) + '</p>'
        : '<div class="ns-code"><pre aria-hidden="true"><code data-ns-hl>' + highlight(ed.code) + '</code></pre><textarea data-ns-code spellcheck="false" aria-label="Node source code" wrap="off">' + esc(ed.code) + '</textarea></div>') +
      '<div class="ns-row"><button class="wb-action primary" data-ns-save ' + (S.busy ? 'disabled' : '') + '>' + (ed.isNew ? 'Publish node' : 'Publish new version') + '</button><button class="wb-action secondary" data-ns-run ' + (ed.isNew ? 'disabled title="Publish first, then test the saved revision"' : '') + '>Test with sample event</button>' +
      (ed.isNew ? '' : '<button class="wb-action secondary" data-ns-export-node>Export as pack</button><button class="wb-action danger" data-ns-delete>Delete</button>') + '</div>' + (ed.isNew ? '' : renderTestPanel() + renderRevisions()) + '</section>';
  }
  function renderTestPanel() {
    const t = S.test || { kind: 'reply', text: 'my reply', quotedText: 'original text', quotedMedia: false, inputs: '{}', config: '{}', result: null };
    S.test = t;
    const opt = v => '<option value="' + v + '"' + (t.kind === v ? ' selected' : '') + '>' + v + '</option>';
    const r = t.result;
    let res = '';
    if (r) {
      res = '<div class="ns-result ' + (r.ok ? 'ok' : 'bad') + '"><b>' + (r.ok ? 'Succeeded' : 'Failed: ' + esc(r.outcome || 'error')) + '</b>' + (r.message ? '<p>' + esc(r.message) + '</p>' : '') +
        (r.outputs ? '<h4>Outputs</h4><pre>' + esc(JSON.stringify(r.outputs, null, 2)) + '</pre>' : '') + (r.logs && r.logs.length ? '<h4>Log</h4><pre>' + esc(r.logs.join('\n')) + '</pre>' : '') +
        (r.denials && r.denials.length ? '<h4>Denied</h4><pre>' + esc(JSON.stringify(r.denials, null, 2)) + '</pre>' : '') + '<small>Simulated run: ' + (r.capabilityCalls || 0) + ' capability calls · nothing was sent or saved.</small></div>';
    }
    return '<section class="ns-test"><h3>Sample test</h3><div class="ns-grid2"><label class="wb-config-field"><span>Event</span><select data-ns-t="kind">' + ['message', 'reply', 'reaction', 'media'].map(opt).join('') + '</select></label>' +
      '<label class="wb-config-field"><span>Message text</span><input data-ns-t="text" value="' + esc(t.text) + '"></label><label class="wb-config-field"><span>Quoted text (replies)</span><input data-ns-t="quotedText" value="' + esc(t.quotedText) + '"></label>' +
      '<label class="ns-chk"><input type="checkbox" data-ns-t="quotedMedia" ' + (t.quotedMedia ? 'checked' : '') + '> Quoted message has media</label></div>' +
      '<label class="wb-config-field"><span>Inputs (JSON)</span><textarea data-ns-t="inputs" rows="2" spellcheck="false">' + esc(t.inputs) + '</textarea></label><label class="wb-config-field"><span>Config values (JSON)</span><textarea data-ns-t="config" rows="2" spellcheck="false">' + esc(t.config) + '</textarea></label>' + res + '</section>';
  }
  function renderRevisions() {
    if (!S.revisions.length) return '';
    return '<section class="ns-versions"><h3>Version history</h3><ul>' + S.revisions.slice().reverse().map(r => '<li><span>Revision ' + esc(r.revision) + ' · v' + esc(r.version ?? r.manifest?.version ?? '?') + ' · ' + esc((r.savedAt || r.createdAt || '').slice(0, 16).replace('T', ' ')) + '</span>' + (r.revision === S.ed.expectedRevision ? '<em>current</em>' : '<button class="wb-action secondary" data-ns-rollback="' + esc(r.revision) + '">Roll back to this</button>') + '</li>').join('') + '</ul></section>';
  }
  function renderPacks() {
    const d = S.data;
    return '<p class="ns-note">Packs are JSON bundles of nodes stored in <code>' + esc(d.directory) + '</code>. They contain no server code: every node runs only in the sandbox.</p>' +
      '<div class="ns-row"><label class="wb-action secondary ns-file">Import pack file<input type="file" accept="application/json,.json" data-ns-file hidden></label></div>' +
      '<label class="wb-config-field"><span>…or paste pack JSON</span><textarea data-ns-f-pack rows="5" spellcheck="false">' + esc(S.packDraft) + '</textarea></label><div class="ns-row"><button class="wb-action secondary" data-ns-validate>Validate</button><button class="wb-action primary" data-ns-install>Install</button></div>' +
      (S.packCheck ? '<div class="ns-result ' + (S.packCheck.ok ? 'ok' : 'bad') + '"><b>' + (S.packCheck.ok ? esc(S.packCheck.name) + ' v' + S.packCheck.version + ' is valid' : esc(S.packCheck.error)) + '</b>' + (S.packCheck.ok ? '<p>' + S.packCheck.engines.length + ' node(s) · compatibility: ' + (S.packCheck.compatibility.compatible ? 'compatible' : esc(S.packCheck.compatibility.problems.map(p => p.message).join(' '))) + '</p>' : '') + '</div>' : '') +
      '<h2 class="ns-h">Installed packs <span>' + d.packs.length + '</span></h2>' + (d.packs.length ? d.packs.map(packCard).join('') : '<p class="ns-empty">No packs installed.</p>') +
      '<h2 class="ns-h">Create a pack</h2><p class="ns-note">Bundle your own nodes (IDs must start with the pack ID and a dash) to move them to another server.</p><div class="ns-grid2"><label class="wb-config-field"><span>Pack ID</span><input data-ns-mk="id" placeholder="mypack"></label><label class="wb-config-field"><span>Pack name</span><input data-ns-mk="name"></label></div><label class="wb-config-field"><span>Node IDs (comma separated)</span><input data-ns-mk="nodes"></label><button class="wb-action secondary" data-ns-mkpack>Create pack</button>';
  }
  function packCard(p) {
    return '<article class="ns-card wide"><b>' + esc(p.name) + '</b><small>' + esc(p.id) + ' · v' + p.version + (p.pinnedVersion ? ' · pinned to v' + p.pinnedVersion : '') + (p.legacy ? ' · legacy file' : '') + '</small><p>' + esc(p.description || '') + '</p>' +
      '<div class="ns-tags">' + p.engines.map(e => '<span class="' + (e.enabled ? '' : 'off') + '">' + esc(e.id) + '</span>').join('') + '</div>' + (p.history.length ? '<small>History: ' + p.history.map(h => 'v' + h.version + ' (' + esc(h.action) + ')').join(' → ') + '</small>' : '') +
      '<div class="ns-row"><a class="wb-action secondary" href="/aharane/api/node-packs/' + encodeURIComponent(p.id) + '/export" download>Export</a><button class="wb-action secondary" data-ns-pack-toggle="' + esc(p.id) + '" data-on="' + (p.engines.every(e => e.enabled) ? 1 : 0) + '">' + (p.engines.every(e => e.enabled) ? 'Disable' : 'Enable') + '</button>' +
      '<button class="wb-action secondary" data-ns-pin="' + esc(p.id) + '" data-v="' + p.version + '" data-pinned="' + (p.pinnedVersion ? 1 : 0) + '">' + (p.pinnedVersion ? 'Unpin' : 'Pin version') + '</button><button class="wb-action secondary" data-ns-pack-versions="' + esc(p.id) + '">Versions</button><button class="wb-action danger" data-ns-pack-remove="' + esc(p.id) + '">Remove</button></div>' + (S['versions_' + p.id] ? '<div class="ns-row">' + S['versions_' + p.id].map(v => '<span class="ns-tags"><span>v' + v.version + (v.current ? ' current' : '') + '</span></span>' + (v.current ? '' : '<button class="wb-action secondary" data-ns-pack-rollback="' + esc(p.id) + '" data-v="' + v.version + '">Restore v' + v.version + '</button>')).join('') + '</div>' : '') + '</article>';
  }
  function renderUpdates() {
    const s = S.data.settings, u = S.updates;
    return '<p class="ns-note">Node updates are separate from provider, Baileys and backend updates. Updates are fetched only from the HTTPS index you configure, verified by signature (when a public key is configured) and sha256, and never run outside the sandbox.</p>' +
      '<label class="wb-config-field"><span>Update index URL (HTTPS)</span><input data-ns-index value="' + esc(s.indexUrl || '') + '" placeholder="https://updates.example.com/aharane/index.json"></label>' +
      '<label class="wb-config-field"><span>Automatic updates</span><select data-ns-auto><option value="off"' + (s.autoUpdate !== 'compatible' ? ' selected' : '') + '>Off: I install updates myself</option><option value="compatible"' + (s.autoUpdate === 'compatible' ? ' selected' : '') + '>Install compatible, non-breaking updates from a signed index</option></select></label>' +
      '<div class="ns-row"><button class="wb-action secondary" data-ns-savesettings>Save settings</button><button class="wb-action primary" data-ns-check>Check for updates</button></div>' +
      (u ? '<div class="ns-result ' + (u.updates.length ? 'ok' : '') + '"><b>' + (u.updates.length ? u.updates.length + ' update(s) available' : 'Everything is up to date') + '</b><p>Index signature: ' + (u.signatureVerified ? 'verified' : 'not verified (no public key configured)') + '</p>' +
        u.updates.map(x => '<article class="ns-card wide"><b>' + esc(x.name) + '</b><small>v' + x.installedVersion + ' → v' + x.availableVersion + (x.pinned ? ' · pinned' : '') + '</small><p>' + esc(x.changelog) + '</p>' + (x.compatible ? '' : '<p class="ns-note err">Needs a ' + esc(x.component) + ' update first: ' + esc(x.problems.map(p => p.message).join(' ')) + '</p>') +
          '<div class="ns-row"><button class="wb-action secondary" data-ns-preview="' + esc(x.id) + '" ' + (x.pinned ? 'disabled' : '') + '>Preview changes</button><button class="wb-action primary" data-ns-apply="' + esc(x.id) + '" ' + (!x.compatible || x.pinned ? 'disabled' : '') + '>Install update</button></div></article>').join('') + '</div>' : '') +
      (S.preview ? '<div class="ns-result ' + (S.preview.breaking ? 'bad' : 'ok') + '"><b>Update report for ' + esc(S.preview.id) + ' v' + esc(S.preview.version) + '</b><p>' + esc(S.preview.changelog || '') + '</p><ul>' + S.preview.changes.map(c => '<li>' + esc(c.id) + ': ' + esc(c.change) + (c.breaking.length ? ' — breaking: ' + esc(c.breaking.join('; ')) : '') + '</li>').join('') + '</ul>' + (S.preview.breaking ? '<button class="wb-action danger" data-ns-apply="' + esc(S.preview.id) + '" data-force="1">Install anyway</button>' : '') + '</div>' : '');
  }
  function renderProvider() {
    const p = S.provider, d = S.data;
    return '<p class="ns-note">Versions: Aharane provider ' + d.provider.providerVersion + ' · SDK ' + esc(d.provider.sdkVersion) + ' · Baileys ' + esc(d.provider.baileysVersion || 'unknown') + ' · backend ' + esc(d.provider.aharaneVersion || 'unknown') + '</p><div class="ns-row"><button class="wb-action secondary" data-ns-probe>Check provider health</button></div>' +
      (p ? '<div class="ns-result ' + (p.connected ? 'ok' : 'bad') + '"><b>WhatsApp connection: ' + (p.connected ? 'connected' : 'not connected') + '</b><ul>' + (p.capabilities || []).map(c => '<li>' + esc(c.id) + ': ' + (c.available ? 'available' : 'unavailable') + '</li>').join('') + '</ul>' + (p.guidance ? '<h4>If something breaks</h4><ul>' + Object.entries(p.guidance).map(([k, v]) => '<li><b>' + esc(k) + '</b>: ' + esc(v) + '</li>').join('') + '</ul>' : '') + '</div>' : '') +
      '<h2 class="ns-h">Saved content</h2><p class="ns-note">Private: ' + d.saved.private.items + ' items · Public: ' + d.saved.public.items + ' items. Accounts are isolated from each other.</p>';
  }
  function renderDocs() {
    const rows = S.data.capabilities.map(c => '<tr><td><code>' + esc(c.id) + '</code></td><td>' + esc(c.permission || '') + '</td><td>' + esc(c.summary || '') + '</td></tr>').join('');
    return '<p class="ns-note">Your node exports <code>async function execute(input, context)</code> (or <code>run</code>). It receives typed JSON values and plain references (<code>{kind:"message", ref}</code>), never WhatsApp objects, sockets or credentials. Full reference: <code>docs/NODE-SDK.md</code>.</p>' +
      '<pre class="ns-ref">context.event            // what triggered the workflow\ncontext.config           // values from your config fields\ncontext.message.current() / quoted(msg) / send(text) / reply(text) / react(emoji, msg)\ncontext.media.download(msg) / send(media)\ncontext.content.save({collection,key,message|media|value}) / get / list / remove\ncontext.group.info() / update({subject})   // owner only\ncontext.workflow.call(id, input)\ncontext.log(...)  context.has(permission)</pre><div class="ns-table"><table><thead><tr><th>Capability</th><th>Permission</th><th>What it does</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  // ---- behaviour ----
  async function load(keepMessage) {
    S.loading = true; if (!keepMessage) { S.error = ''; S.message = ''; }
    try { S.data = await S.ctx.api('whatsapp-nodes'); } catch (e) { S.error = e.message; }
    S.loading = false; draw();
  }
  function draw() { const v = S.ctx && S.ctx.view(); if (v) { const keep = document.activeElement && document.activeElement.dataset ? Object.keys(document.activeElement.dataset)[0] : null; v.innerHTML = '<main class="wb-workspace ns-screen">' + render() + '</main>'; bind(v); void keep; } }
  async function act(fn, ok) {
    S.busy = true; S.error = ''; S.message = ''; draw();
    try { const r = await fn(); if (ok) S.message = typeof ok === 'function' ? ok(r) : ok; return r; }
    catch (e) { S.error = e.message; return null; }
    finally { S.busy = false; await load(true); }
  }
  async function openNode(id) {
    const r = await S.ctx.api('engines/' + encodeURIComponent(id));
    S.ed = editorFrom(r.engine); S.test = null; S.tab = 'editor';
    try { S.revisions = (await S.ctx.api('engines/' + encodeURIComponent(id) + '/revisions')).revisions || []; } catch { S.revisions = []; }
    draw();
  }
  function readEditorFields(v) {
    const ed = S.ed;
    v.querySelectorAll('[data-ns-f]').forEach(el => { ed[el.dataset.nsF] = el.value; });
    v.querySelectorAll('[data-ns-perm]').forEach(el => { const p = el.dataset.nsPerm; ed.permissions = ed.permissions.filter(x => x !== p); if (el.checked) ed.permissions.push(p); });
    const code = v.querySelector('[data-ns-code]'); if (code) ed.code = code.value;
  }
  function readTest(v) { v.querySelectorAll('[data-ns-t]').forEach(el => { S.test[el.dataset.nsT] = el.type === 'checkbox' ? el.checked : el.value; }); }
  async function saveNode(v) {
    readEditorFields(v);
    const ed = S.ed;
    await act(async () => {
      const manifest = manifestFrom(ed);
      const body = ed.kind === 'recipe' ? { manifest } : { manifest, code: ed.code };
      if (ed.kind === 'recipe') body.code = '';
      const r = ed.isNew ? await S.ctx.api('engines', { method: 'POST', body }) : await S.ctx.api('engines/' + encodeURIComponent(ed.id), { method: 'PUT', body: { ...body, expectedVersion: ed.expectedVersion, expectedRevision: ed.expectedRevision } });
      S.ed = editorFrom(r.engine);
      S.revisions = (await S.ctx.api('engines/' + encodeURIComponent(ed.id) + '/revisions')).revisions || [];
      return r;
    }, 'Node published. It is now in the Command Builder library.');
  }
  async function runTest(v) {
    readEditorFields(v); readTest(v);
    const t = S.test;
    await act(async () => {
      let inputs, config; try { inputs = JSON.parse(t.inputs || '{}'); config = JSON.parse(t.config || '{}'); } catch { throw new Error('Test inputs and config must be valid JSON.'); }
      const r = await fetch('/aharane/api/engines/' + encodeURIComponent(S.ed.id) + '/sample-run', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ revision: S.ed.expectedRevision, inputs, config, sample: { kind: t.kind, text: t.text, quotedText: t.quotedText, quotedMedia: t.quotedMedia } }) });
      t.result = await r.json().catch(() => ({ ok: false, outcome: 'error', message: 'Invalid response.' }));
    });
  }
  const post = (path, body) => S.ctx.api(path, { method: 'POST', body: body || {} });
  function bind(v) {
    v.onclick = async ev => {
      const b = ev.target.closest('button,[data-ns-tab]'); if (!b) return;
      const d = b.dataset;
      if ('nsBack' in d) return S.ctx.back();
      if ('nsTab' in d) { if (S.tab === 'editor' && S.ed) readEditorFields(v); S.tab = d.nsTab; S.error = S.message = ''; draw(); if (d.nsTab === 'provider' && !S.provider) probe(); return; }
      if ('nsReload' in d) return act(() => post('node-packs/reload'), r => 'Reloaded: ' + r.packs.length + ' pack(s), ' + r.errors.length + ' error(s).');
      if ('nsNew' in d) { S.ed = blankEditor(); S.test = null; S.revisions = []; S.tab = 'editor'; return draw(); }
      if ('nsOpen' in d) return openNode(d.nsOpen).catch(e => { S.error = e.message; draw(); });
      if ('nsToggle' in d) return act(() => post('engines/' + encodeURIComponent(d.nsToggle) + '/enabled', { enabled: d.on !== '1' }), d.on === '1' ? 'Node disabled. Workflows using it will report it as disabled.' : 'Node enabled.');
      if ('nsSave' in d) return saveNode(v);
      if ('nsRun' in d) return runTest(v);
      if ('nsDelete' in d) { if (!confirm('Delete this node and all its versions?')) return; return act(async () => { await S.ctx.api('engines/' + encodeURIComponent(S.ed.id), { method: 'DELETE', body: { confirm: true } }); S.ed = null; S.tab = 'nodes'; }, 'Node deleted.'); }
      if ('nsRollback' in d) { if (!confirm('Restore this revision as a new revision?')) return; return act(async () => { const r = await post('engines/' + encodeURIComponent(S.ed.id) + '/rollback', { revision: Number(d.nsRollback) }); await openNode(S.ed.id); return r; }, 'Rolled back. History was kept.'); }
      if ('nsExportNode' in d) { return act(async () => { const id = S.ed.id.split(/[-_]/)[0]; const r = await post('node-packs/create', { id, name: S.ed.name, engineIds: [S.ed.id] }); download(r.pack); }, 'Pack file downloaded. Node IDs must start with the pack ID.'); }
      if ('nsValidate' in d || 'nsInstall' in d) {
        S.packDraft = v.querySelector('[data-ns-f-pack]').value;
        let pack; try { pack = JSON.parse(S.packDraft); } catch { S.error = 'That is not valid JSON.'; return draw(); }
        if ('nsValidate' in d) { try { S.packCheck = await post('node-packs/validate', { pack }); } catch (e) { S.packCheck = { ok: false, error: e.message }; } return draw(); }
        return act(() => post('node-packs/install', { pack }), r => 'Installed ' + r.id + ' v' + r.version + ' (' + r.status + ').');
      }
      if ('nsMkpack' in d) { const g = k => v.querySelector('[data-ns-mk="' + k + '"]').value.trim(); return act(async () => { const r = await post('node-packs/create', { id: g('id'), name: g('name'), engineIds: g('nodes').split(/[,\s]+/).filter(Boolean) }); download(r.pack); }, 'Pack created and downloaded.'); }
      if ('nsPackToggle' in d) return act(() => post('node-packs/' + encodeURIComponent(d.nsPackToggle) + '/enabled', { enabled: d.on !== '1' }), 'Pack updated.');
      if ('nsPin' in d) return act(() => post('node-packs/' + encodeURIComponent(d.nsPin) + '/pin', { version: d.pinned === '1' ? null : Number(d.v) }), d.pinned === '1' ? 'Pack unpinned.' : 'Pack pinned: updates will skip it.');
      if ('nsPackVersions' in d) { const r = await S.ctx.api('node-packs/' + encodeURIComponent(d.nsPackVersions) + '/versions'); S['versions_' + d.nsPackVersions] = r.versions; return draw(); }
      if ('nsPackRollback' in d) { if (!confirm('Restore pack version ' + d.v + '? Its nodes return to that content as new revisions.')) return; return act(() => post('node-packs/' + encodeURIComponent(d.nsPackRollback) + '/rollback', { version: Number(d.v) }), 'Pack restored.'); }
      if ('nsPackRemove' in d) { if (!confirm('Remove this pack and its nodes?')) return; return act(() => S.ctx.api('node-packs/' + encodeURIComponent(d.nsPackRemove), { method: 'DELETE', body: { confirm: true } }), 'Pack removed.'); }
      if ('nsSavesettings' in d) return act(() => post('node-packs/settings', { indexUrl: v.querySelector('[data-ns-index]').value.trim(), autoUpdate: v.querySelector('[data-ns-auto]').value }), 'Update settings saved.');
      if ('nsCheck' in d) { S.updates = null; S.preview = null; return act(async () => { S.updates = await S.ctx.api('node-packs/updates'); }, 'Update check finished.'); }
      if ('nsPreview' in d) return act(async () => { const r = await post('node-packs/' + encodeURIComponent(d.nsPreview) + '/update/preview'); S.preview = { ...r, id: d.nsPreview }; });
      if ('nsApply' in d) return act(async () => { const r = await post('node-packs/' + encodeURIComponent(d.nsApply) + '/update', { allowBreaking: d.force === '1' }); S.preview = null; S.updates = await S.ctx.api('node-packs/updates').catch(() => null); return r; }, 'Update installed. Previous versions stay available for rollback.');
      if ('nsProbe' in d) return probe();
    };
    v.onchange = ev => {
      const el = ev.target;
      if (el.matches('[data-ns-category]')) { S.category = el.value; draw(); }
      else if (el.matches('[data-ns-f="kind"]')) { readEditorFields(v); S.ed.kind = el.value; if (el.value === 'recipe') S.ed.entryPoint = 'run'; draw(); }
      else if (el.matches('[data-ns-file]')) { const f = el.files && el.files[0]; if (!f) return; if (f.size > 1024 * 1024) { S.error = 'Pack files are limited to 1 MiB.'; return draw(); } f.text().then(t => { S.packDraft = t; S.packCheck = null; draw(); }); }
    };
    v.oninput = ev => {
      const el = ev.target;
      if (el.matches('[data-ns-search]')) { S.search = el.value; const pos = el.selectionStart; draw(); const n = v.querySelector('[data-ns-search]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
      else if (el.matches('[data-ns-code]')) { const h = v.querySelector('[data-ns-hl]'); if (h) h.innerHTML = highlight(el.value); }
    };
    const ta = v.querySelector('[data-ns-code]');
    if (ta) {
      const pre = v.querySelector('.ns-code pre');
      ta.onscroll = () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; };
      ta.onkeydown = ev => { if (ev.key === 'Tab') { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); } };
    }
  }
  async function probe() { try { S.provider = await S.ctx.api('whatsapp-nodes/provider'); } catch (e) { S.error = e.message; } draw(); }
  function download(pack) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = pack.id + '-v' + pack.version + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  window.AharaneNodeStudio = {
    open(ctx) { S.ctx = ctx; S.tab = 'nodes'; S.error = S.message = ''; S.search = ''; S.category = 'All'; S.test = null; S.updates = null; S.preview = null; draw(); void load(); },
    redraw() { draw(); },
    _test: { highlight, parsePorts, manifestFrom, blankEditor },
  };
})();
