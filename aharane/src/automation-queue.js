import { performance } from 'node:perf_hooks'
import { totalmem } from 'node:os'

function positiveInteger(value, fallback, max) {
  if (value == null || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > max) throw new RangeError('Invalid automation queue setting.')
  return n
}

// Each account has its own worker budget. Only one job per conversation can
// run at a time. Rotate eligible chats after every completion to avoid starvation.
export function createAutomationQueue({
  concurrency = process.env.AHARANE_AUTOMATION_WORKERS,
  capacity = process.env.AHARANE_AUTOMATION_QUEUE,
  onError = () => {},
} = {}) {
  // Small hosts (about 1 GB) run fewer commands at once to stay within memory.
  const workers = positiveInteger(concurrency, totalmem() <= 1280 * 1024 * 1024 ? 2 : 4, 32)
  const limit = positiveInteger(capacity, workers * 32, 4096)
  const accounts = new Map(['private', 'public'].map(id => [id, {
    lanes: new Map(), ready: new Set(), active: 0, queued: 0, saturated: 0,
    completed: 0, failed: 0, peak: 0, maxWaitMs: 0, maxExecutionMs: 0,
  }]))
  let closed = false
  let resolveDrain
  const drained = new Promise(resolve => { resolveDrain = resolve })
  function checkDrain() {
    if (closed && [...accounts.values()].every(s => !s.active && !s.queued)) resolveDrain()
  }
  function pump(account, state) {
    while (state.active < workers && state.ready.size) {
      const key = state.ready.values().next().value
      state.ready.delete(key)
      const lane = state.lanes.get(key)
      const { work, at } = lane.shift()
      state.queued--
      state.active++
      const started = performance.now()
      state.maxWaitMs = Math.max(state.maxWaitMs, started - at)
      Promise.resolve().then(work).then(() => { state.completed++ }, () => {
        state.failed++
        onError(account)
      }).finally(() => {
        state.maxExecutionMs = Math.max(state.maxExecutionMs, performance.now() - started)
        state.active--
        if (lane.length) state.ready.add(key)
        else state.lanes.delete(key)
        pump(account, state)
        checkDrain()
      })
    }
  }
  return {
    submit(account, key, work) {
      const state = accounts.get(account)
      if (!state || !key || typeof work !== 'function') throw new TypeError('Invalid automation lane.')
      if (closed || state.queued + state.active >= limit) {
        state.saturated++
        return false
      }
      if (!state.lanes.has(key)) {
        state.lanes.set(key, [])
        state.ready.add(key)
      }
      state.lanes.get(key).push({ work, at: performance.now() })
      state.queued++
      state.peak = Math.max(state.peak, state.queued + state.active)
      pump(account, state)
      return true
    },
    snapshot() {
      return Object.fromEntries([...accounts].map(([id, {lanes, ready, ...metrics}]) =>
        [id, { ...metrics, workers, capacity: limit }]))
    },
    close() {
      closed = true
      checkDrain()
      return drained
    },
  }
}
