import { DATA_DIR } from '../config.js'
import { statfs } from 'node:fs/promises'

export function registerInsightRoutes(app, ctx) {
  const { RETAIN_BACKUPS, RETAIN_HISTORY_MS, RETAIN_MEDIA_BUDGET, RETAIN_MEDIA_MS, RETENTION_ENABLED, activityStore, chatAccount, chatStore, requireAdmin } = ctx

  app.get('/api/commands/catalog', requireAdmin, (req, res) => {
    try {
      const account = chatAccount(req.query.account || 'public')
      const registry = account === 'private' ? ctx.privateCommandRegistry : ctx.publicCommandRegistry
      res.json({ ok: true, account, prefix: account === 'private' ? '.' : '!', loadErrors: (registry.errors || []).map(({ file, error, usingPrevious }) => ({ file, error, usingPrevious })), commands: registry.canonical.filter(command => !command.hidden).map(command => ({ name: command.name, description: command.description || '', aliases: command.aliases || [], usage: command.usage || '', ownerOnly: command.ownerOnly === true })) })
    } catch (error) { res.status(400).json({ ok: false, error: error.message }) }
  })

  app.get('/api/analytics/messages', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, ...(await chatStore.analytics({ timeZone: req.query.timeZone, month: req.query.month, period: req.query.period || 'month', account: req.query.account || 'all' })) }) }
    catch (error) { res.status(error.status || 500).json({ ok: false, error: error.status ? error.message : 'Activity report unavailable.' }) }
  })

  app.get('/api/metrics', requireAdmin, async (_req, res) => {
    res.json({ ok: true, ...(await chatStore.metrics()) })
  })
  app.get('/api/activity', requireAdmin, async (req, res) => {
    const entries = await activityStore.list({ limit: req.query.limit, level: req.query.level, query: req.query.q })
    res.json({ ok: true, entries })
  })
  app.delete('/api/activity', requireAdmin, async (_req, res) => {
    await activityStore.clear()
    res.json({ ok: true })
  })
  app.get('/api/storage', requireAdmin, async (_req, res) => {
    try {
      const disk = await statfs(DATA_DIR)
      const media = await chatStore.mediaUsage()
      const diskTotal = Number(disk.blocks) * Number(disk.bsize)
      const diskFree = Number(disk.bavail) * Number(disk.bsize)
      const info = await chatStore.retentionInfo().catch(() => null)
      const retention = {
        enabled: RETENTION_ENABLED, dryRun: process.env.AHARANE_PRUNE_DRY_RUN === 'true', mediaDays: RETAIN_MEDIA_MS / 86_400_000, historyDays: RETAIN_HISTORY_MS / 86_400_000,
        mediaBudgetBytes: RETAIN_MEDIA_BUDGET, backupsToKeep: RETAIN_BACKUPS, last: ctx.retentionStatus, info,
      }
      res.json({ ok: true, disk: { totalBytes: diskTotal, freeBytes: diskFree, usedBytes: Math.max(0, diskTotal - diskFree) }, media, retention })
    } catch {
      res.status(500).json({ ok: false, error: 'Could not read server storage usage.' })
    }
  })
}
