// Runs one Engine in a dedicated worker thread. The main thread owns
// concurrency, cancellation, the hard timeout and the capability broker, and can terminate this worker.
import { parentPort, workerData } from 'node:worker_threads'
import { EngineExecutionError, executeCustomEngineInline } from './engine-runtime.js'

const unlimited = { acquire: async () => () => {} }

// Capability calls cross the thread boundary as plain messages; the worker never holds the broker, a socket
// or any credential.
let sequence = 0
const waiting = new Map()
parentPort.on('message', message => {
  if (message?.t !== 'cap-result') return
  const entry = waiting.get(message.n)
  if (!entry) return
  waiting.delete(message.n)
  if (message.ok) entry.resolve(message.value)
  else {
    const error = new EngineExecutionError(message.error?.code === 'policy_denied' ? 'policy_denied' : message.error?.code === 'resource_exhausted' ? 'resource_exhausted' : 'runtime_error', String(message.error?.message || 'Capability failed.'))
    error.code = message.error?.code
    entry.reject(error)
  }
})
const capabilityHost = workerData.hasCapabilityHost ? {
  call: (_grant, id, args) => new Promise((resolve, reject) => {
    const n = ++sequence
    waiting.set(n, { resolve, reject })
    parentPort.postMessage({ t: 'cap', n, id, args })
  }),
} : null

try {
  const { engine, inputValues, sandboxContext } = workerData
  const result = await executeCustomEngineInline(engine, inputValues, { limiter: unlimited, capabilityHost, sandboxContext })
  parentPort.postMessage({ ok: true, result })
} catch (error) {
  if (error instanceof EngineExecutionError) {
    parentPort.postMessage({
      ok: false,
      error: {
        outcome: error.outcome,
        message: error.message,
        denials: error.denials || [],
      },
    })
  } else {
    parentPort.postMessage({
      ok: false,
      error: {
        outcome: 'infrastructure',
        message: 'The Engine sandbox failed unexpectedly.',
        denials: [],
      },
    })
  }
}
