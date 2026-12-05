import { downloadMediaMessage } from '@itsliaaa/baileys'
import { DATA_DIR, logger } from '../config.js'
import { httpResponseForEnvelope, invokeEngine } from '../engine-invocation.js'
import { validatePackDefinition } from '../node-pack-store.js'
import { checkCompatibility } from '../node-compat.js'
import { compileRecipe, validateRecipe, recipePermissions } from '../node-recipe.js'
import { CAPABILITY_CATALOG, PROVIDER_VERSION, SDK_VERSION, createCapabilityBroker, probeProvider } from '../whatsapp-capabilities.js'
import { ENGINE_PERMISSIONS, validateEngineManifest, compareEngineInterfaces } from '../engine-contract.js'
import { executeCustomEngine } from '../engine-runtime.js'
import { currentVisualNodeLibrary, registerEngineNode, unregisterEngineNode, setEngineNodeEnabled, workflowsUsingEngine, isEngineNodeDisabled } from '../visual-command-builder.js'

/** Recipe nodes carry no hand-written code: the source is generated from the recipe (and re-generated on every save). */
export function prepareEngineSave(manifest, code) {
  const checked = validateEngineManifest(manifest)
  if (checked.kind !== 'recipe') return { manifest, code }
  return { manifest, code: compileRecipe(checked.recipe, checked) }
}


export function registerNodePlatformRoutes(app, ctx) {
  const { accountRuntime, engineStore, nodeUpdateService, NODE_ENVIRONMENT, requireAdmin, savedContentStore, serverNodePackStore, visualCommandStore } = ctx
  // ---------------------------------------------------------------------------------------------
  // Node Studio: the WhatsApp node platform (capabilities, packs, versions, enable/disable, updates).
  // Everything below is administrator-only. Code only ever reaches the sandboxed Engine store; no route
  // writes server modules, and sample runs use a simulation broker that never touches WhatsApp.
  // ---------------------------------------------------------------------------------------------
  const adminError = (res, error, status = 400) => res.status(status).json({
    ok: false, error: String(error?.message || error).slice(0, 400),
    ...(error?.compatibility ? { compatibility: error.compatibility } : {}), ...(error?.usedBy ? { usedBy: error.usedBy } : {}),
    ...(error?.changes ? { changes: error.changes } : {}),
  })
  const REQUIRED_ENGINE_ID = /^[a-z][a-z0-9_-]{0,47}$/
  
  async function describeEnginesForStudio() {
    const installed = await serverNodePackStore.listInstalled()
    const packOf = new Map()
    for (const pack of installed) for (const engine of pack.engines) packOf.set(engine.id, { id: pack.id, version: pack.version, name: pack.name })
    const disabled = new Set(await serverNodePackStore.disabledNodes())
    const usage = visualCommandStore.list()
    return (await engineStore.list()).map(engine => ({
      ...engine, enabled: !disabled.has(engine.id), pack: packOf.get(engine.id) || null,
      usedBy: workflowsUsingEngine(usage, engine.id).map(workflow => ({ id: workflow.id, name: workflow.name })),
    }))
  }
  
  app.get('/api/whatsapp-nodes', requireAdmin, async (_req, res) => {
    try {
      const library = currentVisualNodeLibrary()
      const engines = await describeEnginesForStudio()
      const builtinCount = library.reduce((sum, group) => sum + group.nodes.filter(node => !node.type.startsWith('engine.')).length, 0)
      const categories = [...new Set([...library.map(group => group.category), ...engines.map(engine => engine.category || 'Engine')])]
      res.json({
        ok: true,
        provider: { providerVersion: PROVIDER_VERSION, sdkVersion: SDK_VERSION, baileysVersion: NODE_ENVIRONMENT.baileysVersion, aharaneVersion: NODE_ENVIRONMENT.aharaneVersion },
        library, engines, categories, builtinCount,
        permissions: ENGINE_PERMISSIONS, capabilities: CAPABILITY_CATALOG,
        packs: await serverNodePackStore.listInstalled(), settings: await serverNodePackStore.settings(),
        directory: serverNodePackStore.directory, saved: { private: await savedContentStore.stats('private'), public: await savedContentStore.stats('public') },
      })
    } catch (error) { adminError(res, error, 500) }
  })
  
  // Which provider capabilities are available on the live connection: tells an administrator whether a problem
  // belongs to a node, the Aharane provider, the Baileys dependency or the backend release.
  app.get('/api/whatsapp-nodes/provider', requireAdmin, (_req, res) => {
    const providerSocket = ['public', 'private'].map(id => accountRuntime.get(id)?.socket).find(Boolean) || null
    const probe = probeProvider({ socket: providerSocket, downloadMediaAvailable: typeof downloadMediaMessage === 'function', baileysVersion: NODE_ENVIRONMENT.baileysVersion })
    res.json({ ok: true, connected: Boolean(providerSocket), aharaneVersion: NODE_ENVIRONMENT.aharaneVersion, ...probe,
      guidance: {
        node: 'A single node misbehaves: update or roll back that node or its pack.',
        provider: 'A capability reports unavailable while others work: the Aharane provider needs a backend update.',
        baileys: 'Many capabilities fail after a WhatsApp change: update the pinned Baileys dependency.',
        backend: 'A pack requires a newer provider or backend version: install a full Aharane release.',
      } })
  })
  
  app.post('/api/whatsapp-nodes/recipe/compile', requireAdmin, (req, res) => {
    try {
      const manifest = validateEngineManifest({ ...req.body?.manifest, kind: 'recipe' })
      res.json({ ok: true, code: compileRecipe(manifest.recipe, manifest), permissions: recipePermissions(manifest.recipe) })
    } catch (error) { adminError(res, error) }
  })
  
  // Saved content (read-only inspection and deletion for the account owner's administrator).
  app.get('/api/saved-content/:account', requireAdmin, async (req, res) => {
    try {
      if (!['private', 'public'].includes(req.params.account)) throw new Error('Unknown account.')
      res.json({ ok: true, ...(await savedContentStore.list(req.params.account, { collection: req.query.collection, limit: req.query.limit, offset: req.query.offset })), stats: await savedContentStore.stats(req.params.account) })
    } catch (error) { adminError(res, error) }
  })
  app.delete('/api/saved-content/:account/:id', requireAdmin, async (req, res) => {
    try {
      if (!['private', 'public'].includes(req.params.account)) throw new Error('Unknown account.')
      res.json({ ok: true, deleted: await savedContentStore.remove(req.params.account, { id: req.params.id }) })
    } catch (error) { adminError(res, error) }
  })
  
  // Packs ---------------------------------------------------------------------------------------
  app.post('/api/node-packs/validate', requireAdmin, (req, res) => {
    try {
      const { pack, integrityDeclared } = validatePackDefinition(req.body?.pack)
      res.json({ ok: true, id: pack.id, name: pack.name, version: pack.version, integrity: pack.integrity, integrityDeclared, engines: pack.engines.map(engine => ({ id: engine.manifest.id, name: engine.manifest.name, version: engine.manifest.version, category: engine.manifest.category, kind: engine.manifest.kind, permissions: engine.manifest.permissions })), compatibility: checkCompatibility({ requires: pack.requires, engines: pack.engines.map(engine => engine.manifest) }, NODE_ENVIRONMENT) })
    } catch (error) { adminError(res, error) }
  })
  async function installPackRequest(req, res, source) {
    try {
      const raw = typeof req.body?.pack === 'string' ? JSON.parse(req.body.pack) : req.body?.pack
      const result = await serverNodePackStore.install(raw, { source })
      res.status(201).json({ ok: true, ...result, library: currentVisualNodeLibrary() })
    } catch (error) { adminError(res, error, error instanceof SyntaxError ? 400 : 409) }
  }
  app.post('/api/node-packs/install', requireAdmin, (req, res) => installPackRequest(req, res, 'api'))
  app.post('/api/node-packs/import', requireAdmin, (req, res) => installPackRequest(req, res, 'import'))
  app.post('/api/node-packs/create', requireAdmin, async (req, res) => {
    try {
      const pack = await serverNodePackStore.createPackFromEngines({ id: String(req.body?.id || ''), name: String(req.body?.name || ''), version: Number(req.body?.version) || 1, description: String(req.body?.description || ''), engineIds: Array.isArray(req.body?.engineIds) ? req.body.engineIds.slice(0, 25) : [] })
      if (req.body?.install === true) {
        const result = await serverNodePackStore.install(pack, { source: 'create' })
        return res.status(201).json({ ok: true, pack, ...result })
      }
      res.json({ ok: true, pack })
    } catch (error) { adminError(res, error, 409) }
  })
  app.get('/api/node-packs/updates', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, ...(await nodeUpdateService.check(typeof req.query.url === 'string' ? req.query.url : undefined)) }) } catch (error) { adminError(res, error) }
  })
  app.post('/api/node-packs/updates/auto', requireAdmin, async (_req, res) => {
    try { res.json({ ok: true, ...(await nodeUpdateService.autoUpdate()) }) } catch (error) { adminError(res, error) }
  })
  
  // Optional automatic node updates: only runs when the administrator chose "compatible", an HTTPS index is configured
  // and the index signature verifies (see node-updates.js). Never touches provider, Baileys or backend code.
  const NODE_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
  async function runScheduledNodeUpdate() {
    try {
      const result = await nodeUpdateService.autoUpdate()
      if (result.applied?.length) logger.info({ applied: result.applied.map(item => item.id) }, 'Node packs updated automatically')
    } catch (error) { logger.warn({ err: error.message }, 'Automatic node update check failed') }
  }
  setTimeout(runScheduledNodeUpdate, 60 * 1000).unref()
  setInterval(runScheduledNodeUpdate, NODE_UPDATE_INTERVAL_MS).unref()
  app.post('/api/node-packs/settings', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, settings: await serverNodePackStore.updateSettings({ autoUpdate: req.body?.autoUpdate, indexUrl: req.body?.indexUrl }) }) } catch (error) { adminError(res, error) }
  })
  app.get('/api/node-packs/:id/versions', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, versions: await serverNodePackStore.listVersions(req.params.id) }) } catch (error) { adminError(res, error) }
  })
  app.get('/api/node-packs/:id/export', requireAdmin, async (req, res) => {
    try {
      const pack = await serverNodePackStore.exportPack(req.params.id)
      res.setHeader('Content-Disposition', 'attachment; filename="' + pack.id + '-v' + pack.version + '.json"')
      res.json(pack)
    } catch (error) { adminError(res, error, 404) }
  })
  app.post('/api/node-packs/:id/rollback', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, ...(await serverNodePackStore.rollback(req.params.id, req.body?.version)), library: currentVisualNodeLibrary() }) } catch (error) { adminError(res, error, 409) }
  })
  app.post('/api/node-packs/:id/enabled', requireAdmin, async (req, res) => {
    try {
      const result = await serverNodePackStore.setPackEnabled(req.params.id, req.body?.enabled === true)
      for (const engineId of result.engines) setEngineNodeEnabled(engineId, result.enabled)
      res.json({ ok: true, ...result, library: currentVisualNodeLibrary() })
    } catch (error) { adminError(res, error, 409) }
  })
  app.post('/api/node-packs/:id/pin', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, ...(await serverNodePackStore.setPackPin(req.params.id, req.body?.version ?? null)) }) } catch (error) { adminError(res, error, 409) }
  })
  app.post('/api/node-packs/:id/update/preview', requireAdmin, async (req, res) => {
    try { const { pack, changes, breaking } = await nodeUpdateService.preview(req.params.id, req.body?.url); res.json({ ok: true, version: pack.version, changelog: pack.changelog, changes, breaking }) } catch (error) { adminError(res, error) }
  })
  app.post('/api/node-packs/:id/update', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, ...(await nodeUpdateService.apply(req.params.id, { indexUrl: req.body?.url, allowBreaking: req.body?.allowBreaking === true })), library: currentVisualNodeLibrary() }) } catch (error) { adminError(res, error, 409) }
  })
  app.delete('/api/node-packs/:id', requireAdmin, async (req, res) => {
    try {
      const result = await serverNodePackStore.remove(req.params.id, { confirm: req.body?.confirm })
      res.json({ ok: true, ...result, library: currentVisualNodeLibrary() })
    } catch (error) { adminError(res, error, 409) }
  })
  
  // Individual nodes ----------------------------------------------------------------------------
  app.post('/api/engines/:id/enabled', requireAdmin, async (req, res) => {
    try {
      if (!REQUIRED_ENGINE_ID.test(req.params.id)) throw new Error('Invalid node ID.')
      const result = await serverNodePackStore.setNodeEnabled(req.params.id, req.body?.enabled === true)
      setEngineNodeEnabled(req.params.id, result.enabled)
      res.json({ ok: true, ...result, library: currentVisualNodeLibrary() })
    } catch (error) { adminError(res, error, 409) }
  })
  app.post('/api/engines/:id/rollback', requireAdmin, async (req, res) => {
    try {
      const engine = await serverNodePackStore.rollbackEngine(req.params.id, req.body?.revision)
      registerEngineNode(engine.manifest)
      res.json({ ok: true, engine, library: currentVisualNodeLibrary() })
    } catch (error) { adminError(res, error, 409) }
  })
  // Impact of changing or removing a node: saved workflows that use it, whether they pin a revision, and
  // connections that would break if the interface changed.
  app.get('/api/engines/:id/impact', requireAdmin, async (req, res) => {
    try {
      const engine = await engineStore.get(req.params.id)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      const workflows = workflowsUsingEngine(visualCommandStore.list(), req.params.id).map(workflow => ({
        id: workflow.id, name: workflow.name, account: workflow.account, enabled: workflow.enabled,
        nodes: workflow.nodes.filter(node => node.type === 'engine.' + req.params.id).map(node => ({ id: node.id, pinnedRevision: node.config?.engineRevision ?? null })),
      }))
      let candidate = null
      if (req.query.revision != null) {
        const other = await engineStore.getRevision(req.params.id, req.query.revision)
        if (!other) return res.status(404).json({ ok: false, error: 'Engine revision not found.' })
        candidate = { revision: other.revision, ...compareEngineInterfaces(engine.manifest, other.manifest) }
      }
      res.json({ ok: true, revision: engine.revision, workflows, candidate })
    } catch (error) { adminError(res, error) }
  })
  // Workflow migration: move (or clear) pinned revisions on every workflow node that uses this Engine.
  // Interface changes are never rewritten automatically; only the pin is updated.
  app.post('/api/engines/:id/repin', requireAdmin, async (req, res) => {
    try {
      const engine = await engineStore.get(req.params.id)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      const target = req.body?.revision == null ? null : Number(req.body.revision)
      if (target != null && !await engineStore.getRevision(req.params.id, target)) throw new Error('Engine revision not found.')
      const updated = [], skipped = []
      for (const workflow of workflowsUsingEngine(visualCommandStore.list(), req.params.id)) {
        const nodes = workflow.nodes.map(node => {
          if (node.type !== 'engine.' + req.params.id) return node
          const config = { ...node.config }
          if (target == null) delete config.engineRevision; else config.engineRevision = target
          return { ...node, config }
        })
        try { await visualCommandStore.save({ ...workflow, nodes }, { expectedRevision: workflow.revision }); updated.push(workflow.id) }
        catch (error) { skipped.push({ id: workflow.id, reason: String(error?.message || error).slice(0, 160) }) }
      }
      res.json({ ok: true, updated, skipped })
    } catch (error) { adminError(res, error) }
  })
  
  // Sample run: executes a SAVED node revision in the real sandbox against a SYNTHETIC event with a
  // simulation broker. No WhatsApp message is sent and nothing is saved, so authors can test SDK code safely.
  function sampleMessage(sample, account) {
    const group = sample.chat === 'group'
    const jid = group ? '120363012345678901-1234567890@g.us' : '2348098765432@s.whatsapp.net'
    const sender = '2348012345678@s.whatsapp.net'
    const text = String(sample.text ?? 'Sample message').slice(0, 1000)
    const quotedText = String(sample.quotedText ?? 'Sample quoted message').slice(0, 1000)
    const quotedContent = sample.quotedMedia
      ? { imageMessage: { mimetype: 'image/jpeg', caption: quotedText, fileLength: 4096 } }
      : { conversation: quotedText }
    let content
    if (sample.kind === 'reaction') content = { reactionMessage: { key: { id: 'sample-target', remoteJid: jid, fromMe: true }, text: String(sample.emoji ?? '👍').slice(0, 8) } }
    else if (sample.kind === 'media') content = { imageMessage: { mimetype: 'image/jpeg', caption: text, fileLength: 4096 } }
    else if (sample.kind === 'reply') content = { extendedTextMessage: { text, contextInfo: { stanzaId: 'sample-quoted', participant: sender, quotedMessage: quotedContent } } }
    else content = { conversation: text }
    return { jid, sender, text, message: { key: { id: 'sample-message', remoteJid: jid, fromMe: false, ...(group ? { participant: sender } : {}) }, message: content } }
  }
  app.post('/api/engines/:id/sample-run', requireAdmin, async (req, res) => {
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      const account = ['private', 'public'].includes(req.body?.account) ? req.body.account : 'public'
      const sample = req.body?.sample && typeof req.body.sample === 'object' ? req.body.sample : {}
      const built = sampleMessage(sample, account)
      const event = { sessionId: account, remoteJid: built.jid, sender: built.sender, messageText: built.text, message: built.message, ownJid: '2340000000000@s.whatsapp.net', eventKind: sample.kind || 'message' }
      const broker = createCapabilityBroker({ event, dryRun: true, saved: savedContentStore, isOwner: true })
      const engine = await engineStore.get(req.params.id)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      const wanted = req.body?.revision == null ? engine : await engineStore.getRevision(req.params.id, req.body.revision)
      if (!wanted) return res.status(404).json({ ok: false, error: 'Engine revision not found.' })
      // Message inputs are given as descriptions of the sample message; everything else is passed as typed.
      const inputs = req.body?.inputs && typeof req.body.inputs === 'object' ? { ...req.body.inputs } : {}
      for (const port of wanted.manifest.inputs) if (port.type === 'message' && inputs[port.id] == null) inputs[port.id] = broker.describe(built.message)
      const config = {}
      for (const field of wanted.manifest.configSchema) config[field.id] = req.body?.config?.[field.id] ?? field.default
      const envelope = await invokeEngine({
        store: engineStore, logger, signal: controller.signal,
        executeOptions: { capabilityHost: broker, sandboxContext: { account, config, event: await broker.describeEvent() } },
        request: { engineId: req.params.id, revision: wanted.revision, inputs, source: 'library-test', correlationId: req.body?.correlationId },
      })
      const response = httpResponseForEnvelope(envelope)
      res.status(response.status).json({ ...response.body, simulated: true, sampleEvent: await broker.describeEvent() })
    } catch (error) { adminError(res, error, 500) }
  })
}
