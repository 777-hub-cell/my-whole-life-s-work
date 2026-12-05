import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * Tiny atomic JSON file with debounced writes. `snapshot()` is called at write time, so many quick
 * changes cost one disk write. A missing or unreadable file loads as null (start empty).
 */
export function createJsonState({ file, delayMs = 3000, snapshot }) {
  let timer = null
  let dirty = false
  let queue = Promise.resolve()

  async function write() {
    dirty = false
    const body = JSON.stringify(snapshot())
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const temporary = file + '.' + randomUUID() + '.tmp'
    await writeFile(temporary, body, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await rename(temporary, file)
  }
  const run = () => (queue = queue.then(write).catch(() => {}))

  return {
    async load() {
      try { return JSON.parse(await readFile(file, 'utf8')) } catch { return null }
    },
    touch() {
      dirty = true
      if (delayMs <= 0) return run()
      if (!timer) {
        timer = setTimeout(() => { timer = null; if (dirty) run() }, delayMs)
        timer.unref?.()
      }
      return queue
    },
    async flush() {
      if (timer) { clearTimeout(timer); timer = null }
      if (dirty) run()
      await queue
    },
  }
}
