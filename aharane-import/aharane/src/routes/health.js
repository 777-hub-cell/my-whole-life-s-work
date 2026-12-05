export function registerHealthRoutes(app, ctx) {
  const { automationQueue, chatStore, metrics, requireAdmin, studioClients, triggerQueue } = ctx

  app.get('/api/diagnostics/runtime', requireAdmin, (_req, res) => {
    res.json({ ok: true, ...metrics.snapshot(), storage: chatStore.resources(), studioClients: studioClients.size, automation: automationQueue.snapshot(), triggers: triggerQueue.snapshot() })
  })
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, service: 'aharane' })
  })
}
