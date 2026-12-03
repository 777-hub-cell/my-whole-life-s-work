import { monitorEventLoopDelay, performance } from 'node:perf_hooks'

export function createRuntimeMetrics() {
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  const routes = new Map()
  let slowClients = 0
  function middleware(req, res, next) {
    const start = performance.now()
    res.once('finish', () => {
      // Only Express route templates are safe labels. Raw URLs may contain private identifiers.
      const key = req.method + ' ' + (req.route?.path || '(unmatched)')
      const row = routes.get(key) || { count: 0, errors: 0, totalMs: 0, maxMs: 0 }
      const elapsed = performance.now() - start
      row.count++
      if (res.statusCode >= 400) row.errors++
      row.totalMs += elapsed
      row.maxMs = Math.max(row.maxMs, elapsed)
      routes.set(key, row)
    })
    next()
  }
  return {
    middleware,
    slowClient() { slowClients++ },
    snapshot() {
      return {
        uptimeSeconds: process.uptime(), memoryBytes: process.memoryUsage(),
        cpuMicroseconds: process.cpuUsage(), eventLoopUtilization: performance.eventLoopUtilization().utilization,
        eventLoopDelayP99Ms: delay.count ? delay.percentile(99) / 1e6 : null,
        slowClientDisconnects: slowClients, routes: Object.fromEntries(routes)
      }
    },
    close() { delay.disable() }
  }
}
