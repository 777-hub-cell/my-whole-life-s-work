import { resolveExecutionAuthorization } from '../authorization.js'
import { DATA_DIR, logger } from '../config.js'
import { describeEngineCapabilities, diagnoseEngine, httpResponseForEnvelope, invokeEngine } from '../engine-invocation.js'
import { scheduledDestinationError } from '../schedule-destination.js'
import { assertSupportedWorkflowSchema, currentVisualNodeLibrary, executeVisualWorkflow, exportWorkflow, importWorkflow, normalizeWorkflow, registerEngineNode, unregisterEngineNode, validateWorkflow } from '../visual-command-builder.js'
import { join } from 'node:path'
import { prepareEngineSave } from './node-platform.js'

export function registerAutomationRoutes(app, ctx) {
  const { commandPrefixFor, engineStore, publishStudioEvent, requireAdmin, runStoredEngine, schedulerStore, serverNodePackStore, visualCommandStore } = ctx

  function visualWorkflowCommandConflict(workflow) {
    const trigger = workflow.nodes.find(node => node.type === 'trigger.command')
    if (!trigger) return null
    const registry = workflow.account === 'private' ? ctx.privateCommandRegistry : ctx.publicCommandRegistry
    const names = [trigger.config.command, ...(Array.isArray(trigger.config.aliases) ? trigger.config.aliases : [])]
      .map(value => String(value || '').trim().toLowerCase()).filter(Boolean)
    return names.find(name => registry?.commands?.has(name)) || null
  }

  function visualWorkflowPayload(workflow) {
    return { ...workflow, validation: validateWorkflow(workflow) }
  }

  // Server-managed node packs are JSON files placed by the server administrator in
  // DATA_DIR/node-packs. Pack code becomes a normal revisioned Engine and runs only
  // in the existing isolated QuickJS sandbox; this API never accepts code uploads.
  app.get('/api/node-packs', requireAdmin, async (_req, res) => {
    try {
      res.json({ ok: true, ...(await serverNodePackStore.list()), directory: serverNodePackStore.directory })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.post('/api/node-packs/reload', requireAdmin, async (_req, res) => {
    try {
      const report = await serverNodePackStore.reload()
      res.json({ ok: true, ...report, library: currentVisualNodeLibrary() })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || error) })
    }
  })

  // Custom Engine source is executed in a constrained QuickJS WASM context.
  // Only declared exact HTTPS host allowlists are exposed through the network capability.
  app.get('/api/engines', requireAdmin, async (_req, res) => {
    try {
      res.json({ ok: true, engines: await engineStore.list(), executionAvailable: true })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/engines/:id', requireAdmin, async (req, res) => {
    try {
      const engine = await engineStore.get(req.params.id)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      res.json({ ok: true, engine, executionAvailable: true })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.post('/api/engines', requireAdmin, async (req, res) => {
    try {
      const existing = await engineStore.get(req.body?.manifest?.id)
      if (existing) return res.status(409).json({ ok: false, error: 'Engine already exists. Use the edit endpoint.' })
      const prepared = prepareEngineSave(req.body?.manifest, req.body?.code)
      const engine = await engineStore.save(prepared.manifest, prepared.code)
      registerEngineNode(engine.manifest)
      res.status(201).json({ ok: true, engine, executionAvailable: true, library: currentVisualNodeLibrary() })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.put('/api/engines/:id', requireAdmin, async (req, res) => {
    try {
      if (req.body?.manifest?.id !== req.params.id) throw new Error('Engine ID cannot change. Create a new Engine for a new ID.')
      const current = await engineStore.get(req.params.id)
      if (!current) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      const prepared = prepareEngineSave(req.body.manifest, req.body.code)
      const engine = await engineStore.save(prepared.manifest, prepared.code, req.body.expectedVersion, { expectedRevision: req.body.expectedRevision })
      registerEngineNode(engine.manifest)
      res.json({ ok: true, engine, executionAvailable: true, library: currentVisualNodeLibrary() })
    } catch (error) {
      res.status(409).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/engines/:id/revisions', requireAdmin, async (req, res) => {
    try {
      if (!await engineStore.get(req.params.id)) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      res.json({ ok: true, revisions: await engineStore.listRevisions(req.params.id) })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/engines/:id/revisions/:revision', requireAdmin, async (req, res) => {
    try {
      const engine = await engineStore.getRevision(req.params.id, req.params.revision)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine revision not found.' })
      res.json({ ok: true, engine })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/engines/:id/capabilities', requireAdmin, async (req, res) => {
    try {
      const engine = await engineStore.get(req.params.id)
      if (!engine) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      res.json({ ok: true, revision: engine.revision, sha256: engine.sha256, capabilities: describeEngineCapabilities(engine.manifest), diagnostics: diagnoseEngine(engine) })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  // Engine Library test action: runs a SAVED revision through the same sandbox as workflows. The
  // invocation source is fixed here; a client cannot choose it. Inputs/outputs are never logged.
  app.post('/api/engines/:id/run', requireAdmin, async (req, res) => {
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      const envelope = await invokeEngine({
        store: engineStore,
        logger,
        signal: controller.signal,
        request: {
          engineId: req.params.id,
          revision: req.body?.revision,
          inputs: req.body?.inputs,
          source: 'library-test',
          correlationId: req.body?.correlationId,
        },
      })
      logger.info({ event: 'engine.test-run', engineId: req.params.id, revision: envelope.engine?.revision, outcome: envelope.outcome, correlationId: envelope.correlationId })
      const response = httpResponseForEnvelope(envelope)
      res.status(response.status).json(response.body)
    } catch (error) {
      logger.error({ event: 'engine.test-run-failed', engineId: req.params.id })
      res.status(500).json({ ok: false, outcome: 'infrastructure', message: 'The Engine test run failed unexpectedly.', error: 'The Engine test run failed unexpectedly.' })
    }
  })
  app.delete('/api/engines/:id', requireAdmin, async (req, res) => {
    try {
      const references = visualCommandStore.list().filter(workflow =>
        workflow.nodes.some(node => node.type === 'engine.' + req.params.id || node.config?.engineId === req.params.id)
      )
      const removed = await engineStore.remove(req.params.id, { confirm: req.body?.confirm, usedBy: references })
      if (!removed) return res.status(404).json({ ok: false, error: 'Engine not found.' })
      unregisterEngineNode(req.params.id)
      await serverNodePackStore.forgetNode(req.params.id)
      res.json({ ok: true, library: currentVisualNodeLibrary() })
    } catch (error) {
      res.status(409).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.get('/api/schedules', requireAdmin, async (req, res) => {
    try {
      const account = String(req.query.account || '')
      if (account && !['private', 'public'].includes(account)) return res.status(400).json({ ok: false, error: 'Account must be private or public.' })
      const rows = await schedulerStore.list()
      res.json({ ok: true, schedules: account ? rows.filter(item => item.account === account) : rows })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.post('/api/schedules', requireAdmin, async (req, res) => {
    try {
      const workflowId = String(req.body?.workflowId || '')
      const workflow = visualCommandStore.get(workflowId)
      if (!workflow) return res.status(404).json({ ok: false, error: 'Saved command workflow not found.' })
      const destinationJid = String(req.body?.destinationJid || '')
      const destinationError = scheduledDestinationError(workflow, destinationJid, ctx.ownerConfig)
      if (destinationError) return res.status(400).json({ ok: false, error: destinationError })
      const schedule = await schedulerStore.create({
        ...req.body,
        workflowId,
        account: workflow.account,
        destinationJid,
      })
      publishStudioEvent('scheduler.created', { scheduleId: schedule.id, workflowId, account: workflow.account })
      res.status(201).json({ ok: true, schedule })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.put('/api/schedules/:id', requireAdmin, async (req, res) => {
    try {
      const current = await schedulerStore.get(req.params.id)
      if (!current) return res.status(404).json({ ok: false, error: 'Schedule not found.' })
      const workflow = visualCommandStore.get(current.workflowId)
      if (!workflow) return res.status(409).json({ ok: false, error: 'The scheduled command no longer exists.' })
      const destinationJid = String(req.body?.destinationJid ?? current.destinationJid)
      const destinationError = scheduledDestinationError(workflow, destinationJid, ctx.ownerConfig)
      if (destinationError) return res.status(400).json({ ok: false, error: destinationError })
      const updated = await schedulerStore.update(req.params.id, { ...req.body, destinationJid })
      res.json({ ok: true, schedule: updated })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.post('/api/schedules/:id/enabled', requireAdmin, async (req, res) => {
    try {
      if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ ok: false, error: 'enabled must be true or false.' })
      const current = await schedulerStore.get(req.params.id)
      if (!current) return res.status(404).json({ ok: false, error: 'Schedule not found.' })
      const workflow = visualCommandStore.get(current.workflowId)
      if (req.body.enabled) {
        const destinationError = scheduledDestinationError(workflow, current.destinationJid, ctx.ownerConfig)
        if (destinationError) return res.status(400).json({ ok: false, error: destinationError })
      }
      const updated = await schedulerStore.setEnabled(req.params.id, req.body.enabled)
      res.json({ ok: true, schedule: updated })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.delete('/api/schedules/:id', requireAdmin, async (req, res) => {
    try {
      const removed = await schedulerStore.remove(req.params.id)
      if (!removed) return res.status(404).json({ ok: false, error: 'Schedule not found.' })
      publishStudioEvent('scheduler.deleted', { scheduleId: req.params.id })
      res.json({ ok: true })
    } catch (error) {
      res.status(409).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.get('/api/visual-commands', requireAdmin, (req, res) => {
    const account = String(req.query.account || '')
    if (account && !['private', 'public'].includes(account)) {
      return res.status(400).json({ ok: false, error: 'Account must be private or public.' })
    }
    const workflows = visualCommandStore.list(account || undefined).map(visualWorkflowPayload)
    res.json({ ok: true, workflows, library: currentVisualNodeLibrary(), customNodes: visualCommandStore.listCustomNodes(), storageWarning: visualCommandStore.storageWarning() })
  })

  app.get('/api/custom-nodes', requireAdmin, (_req, res) => {
    res.json({ ok: true, nodes: visualCommandStore.listCustomNodes() })
  })
  app.post('/api/custom-nodes', requireAdmin, async (req, res) => {
    try {
      const node = await visualCommandStore.saveCustomNode(req.body?.node || req.body || {})
      res.status(201).json({ ok: true, node, library: currentVisualNodeLibrary() })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.delete('/api/custom-nodes/:id', requireAdmin, async (req, res) => {
    try {
      if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Confirm custom node deletion.' })
      const removed = await visualCommandStore.removeCustomNode(req.params.id)
      if (!removed) return res.status(404).json({ ok: false, error: 'Custom node not found.' })
      res.json({ ok: true })
    } catch (error) {
      res.status(409).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.post('/api/visual-commands', requireAdmin, async (req, res) => {
    try {
      assertSupportedWorkflowSchema(req.body?.workflow || req.body || {})
      const workflow = normalizeWorkflow(req.body?.workflow || req.body || {})
      const conflict = visualWorkflowCommandConflict(workflow)
      if (conflict) return res.status(409).json({ ok: false, error: 'The command name or alias "' + conflict + '" is already registered in this account.' })
      const saved = await visualCommandStore.save(workflow)
      res.status(201).json({ ok: true, workflow: saved.workflow, validation: saved.validation })
    } catch (error) {
      res.status(error.validation ? 422 : 400).json({ ok: false, error: error.message, validation: error.validation })
    }
  })

  app.put('/api/visual-commands/:id', requireAdmin, async (req, res) => {
    try {
      const current = visualCommandStore.get(req.params.id)
      if (!current) return res.status(404).json({ ok: false, error: 'Workflow not found.' })
      assertSupportedWorkflowSchema(req.body?.workflow || req.body || {})
      const workflow = normalizeWorkflow({ ...(req.body?.workflow || req.body || {}), id: current.id, createdAt: current.createdAt })
      const conflict = visualWorkflowCommandConflict(workflow)
      if (conflict) return res.status(409).json({ ok: false, error: 'The command name or alias "' + conflict + '" is already registered in this account.' })
      // expectedRevision is optional so older clients keep working; when sent, a stale value is rejected.
      const expectedRevision = req.body?.expectedRevision ?? req.body?.workflow?.expectedRevision
      const saved = await visualCommandStore.save(workflow, { expectedRevision })
      res.json({ ok: true, workflow: saved.workflow, validation: saved.validation })
    } catch (error) {
      if (error.conflict) return res.status(409).json({ ok: false, error: error.message, conflict: true, currentRevision: error.currentRevision })
      res.status(error.validation ? 422 : 400).json({ ok: false, error: error.message, validation: error.validation })
    }
  })

  app.delete('/api/visual-commands/:id', requireAdmin, async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Confirm workflow deletion.' })
    const removed = await visualCommandStore.remove(req.params.id)
    if (!removed) return res.status(404).json({ ok: false, error: 'Workflow not found.' })
    res.json({ ok: true })
  })

  app.get('/api/visual-commands/:id/revisions', requireAdmin, (req, res) => {
    if (!visualCommandStore.get(req.params.id)) return res.status(404).json({ ok: false, error: 'Workflow not found.' })
    res.json({ ok: true, revisions: visualCommandStore.listRevisions(req.params.id) })
  })

  app.get('/api/visual-commands/:id/revisions/:revision', requireAdmin, (req, res) => {
    const snapshot = visualCommandStore.getRevision(req.params.id, req.params.revision)
    if (!snapshot) return res.status(404).json({ ok: false, error: 'Workflow revision not found.' })
    res.json({ ok: true, workflow: snapshot, validation: validateWorkflow(snapshot) })
  })

  app.get('/api/visual-commands/:id/export', requireAdmin, (req, res) => {
    const workflow = visualCommandStore.get(req.params.id)
    if (!workflow) return res.status(404).json({ ok: false, error: 'Workflow not found.' })
    res.json({ ok: true, export: exportWorkflow(workflow) })
  })

  app.post('/api/visual-commands/import', requireAdmin, async (req, res) => {
    try {
      const imported = importWorkflow(req.body?.export ?? req.body, { account: req.body?.account })
      const saved = await visualCommandStore.save(imported.workflow)
      res.status(201).json({ ok: true, workflow: saved.workflow, validation: saved.validation })
    } catch (error) {
      res.status(error.validation ? 422 : 400).json({ ok: false, error: error.message, validation: error.validation })
    }
  })

  app.post('/api/visual-commands/:id/test', requireAdmin, async (req, res) => {
    // Tests always run a SAVED revision (default: the latest); an unsaved graph is never executed.
    const latest = visualCommandStore.get(req.params.id)
    if (!latest) return res.status(404).json({ ok: false, error: 'Workflow not found.' })
    const requestedRevision = req.body?.revision
    const workflow = requestedRevision == null ? latest : visualCommandStore.getRevision(req.params.id, requestedRevision)
    if (!workflow) return res.status(404).json({ ok: false, error: 'Workflow revision not found.' })
    const trigger = workflow.nodes.find(node => /^trigger\./.test(node.type))
    const prefix = commandPrefixFor(workflow.account)
    const configuredName = String(trigger?.config?.command || 'hello')
    const messageText = String(req.body?.messageText || (trigger?.type === 'trigger.command'
      ? prefix + configuredName + ' sample'
      : 'Aharane sample message')).slice(0, 4000)
    const groupTest = workflow.account === 'public' &&
      ['groups', 'both'].includes(String(trigger?.config?.chatScope || 'direct'))
    const jid = workflow.account === 'private'
      ? '2348012345678@s.whatsapp.net'
      : groupTest ? '120363012345678901-1234567890@g.us' : '2348098765432@s.whatsapp.net'
    const senderJid = workflow.account === 'private' ? jid : '2348012345678@s.whatsapp.net'
    // The preview message is shaped to the trigger being tested, so reaction, media and reply workflows are exercised too.
    const sampleQuoted = trigger?.config?.onlyQuotedMedia === true || trigger?.config?.onlyQuotedMedia === 'true'
      ? { imageMessage: { mimetype: 'image/jpeg', caption: 'Aharane safe test quoted image', fileLength: 2048 } }
      : { conversation: 'Aharane safe test quoted message' }
    const sampleContent = trigger?.type === 'trigger.reaction'
      ? { reactionMessage: { key: { id: 'aharane-safe-test-target', remoteJid: jid, fromMe: true }, text: String(req.body?.emoji || '👍').slice(0, 8) } }
      : trigger?.type === 'trigger.media'
        ? { imageMessage: { mimetype: 'image/jpeg', caption: messageText, fileLength: 2048 } }
        : { extendedTextMessage: { text: messageText, contextInfo: { stanzaId: 'aharane-safe-test-quoted-message', quotedMessage: sampleQuoted } } }
    const message = {
      key: {
        id: 'aharane-safe-test-message',
        remoteJid: jid,
        fromMe: workflow.account === 'private',
        ...(groupTest ? { participant: senderJid } : {}),
      },
      message: sampleContent,
    }
    // The dry-run is an authenticated admin preview with stubbed sends; its
    // privileges still come from the evaluator and the configured owners.
    const previewPrivileges = resolveExecutionAuthorization({
      source: 'admin-preview', sessionId: workflow.account, ownerConfig: ctx.ownerConfig,
    })
    try {
      const result = await executeVisualWorkflow(workflow, {
        store: visualCommandStore,
        ...ctx.workflowServices,
        dryRun: true,
        runEngine: runStoredEngine,
        context: {
          ...(trigger?.type === 'trigger.workflowCall' ? { eventKind: 'call', triggerData: req.body?.input ?? null } : {}),
          sessionId: workflow.account,
          privateControl: previewPrivileges.privateControl,
          isPublicOwner: previewPrivileges.isPublicOwner,
          allowedPublicSender: previewPrivileges.allowedPublicSender,
          message,
          messageText,
          sender: senderJid,
          senderJid,
          isGroupChat: groupTest,
          remoteJid: jid,
          commandName: configuredName,
          rawArgs: messageText.trim().split(/\s+/).slice(1).join(' '),
          args: messageText.trim().split(/\s+/).slice(1),
          socket: {
            sendMessage: async () => { throw new Error('Live sends are disabled during tests.') },
            groupMetadata: async () => ({ subject: 'Preview group', participants: [{ id: senderJid, admin: 'admin' }, { id: '2348098765432@s.whatsapp.net', admin: null }] }),
            groupUpdateSubject: async () => { throw new Error('Live group changes are disabled during tests.') },
            groupUpdateDescription: async () => { throw new Error('Live group changes are disabled during tests.') },
            groupParticipantsUpdate: async () => { throw new Error('Live participant changes are disabled during tests.') },
            groupSettingUpdate: async () => { throw new Error('Live group settings are disabled during tests.') },
            updateBlockStatus: async () => { throw new Error('Live contact moderation is disabled during tests.') },
            updateProfileName: async () => { throw new Error('Live profile changes are disabled during tests.') },
            updateProfileStatus: async () => { throw new Error('Live profile changes are disabled during tests.') },
            newsletterCreate: async () => { throw new Error('Live newsletter creation is disabled during tests.') },
            newsletterFollow: async () => { throw new Error('Live newsletter actions are disabled during tests.') },
            newsletterUnfollow: async () => { throw new Error('Live newsletter actions are disabled during tests.') },
          },
        },
      })
      res.json({ ok: result.ok, dryRun: true, result })
    } catch (error) {
      res.status(400).json({ ok: false, dryRun: true, error: String(error?.message || error) })
    }
  })
}
