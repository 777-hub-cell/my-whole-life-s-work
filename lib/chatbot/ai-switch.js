import { join } from 'node:path'
import { createJsonState } from '../util/json-state.js'

export const GROUP_JID = /^\d+(?:-\d+)?@g\.us$/

/**
 * Owner-controlled on/off switches for the AI, saved to disk so they survive restarts.
 *   dm        - every direct chat
 *   groups    - every group (the default for groups without their own override)
 *   overrides - per-group exceptions: true = always on there, false = always off there
 * An override equal to the global value is dropped, so the list stays short.
 */
export function createAiSwitch({ dataDir, onChange = () => {} } = {}) {
  let state = { dm: true, groups: true, overrides: {} }
  const store = dataDir ? createJsonState({ file: join(dataDir, 'ai-switch.json'), delayMs: 0, snapshot: () => ({ version: 1, ...state }) }) : null

  const api = {
    async load() {
      const saved = await store?.load()
      if (!saved || typeof saved !== 'object') return api
      state = {
        dm: saved.dm !== false,
        groups: saved.groups !== false,
        overrides: Object.fromEntries(Object.entries(saved.overrides || {}).filter(([jid, value]) => GROUP_JID.test(jid) && typeof value === 'boolean')),
      }
      return api
    },
    allowed({ isGroup, jid }) {
      if (!isGroup) return state.dm
      const override = state.overrides[jid]
      return override === undefined ? state.groups : override
    },
    /** target: 'dm' | 'groups' | 'all' | 'group' (needs jid). Returns the new status. */
    async set(target, on, jid = '') {
      const value = Boolean(on)
      if (target === 'dm') state.dm = value
      else if (target === 'groups') { state.groups = value; state.overrides = {} }
      else if (target === 'all') { state.dm = value; state.groups = value; state.overrides = {} }
      else if (target === 'group') {
        if (!GROUP_JID.test(jid)) throw new Error('That is not a group id.')
        if (value === state.groups) delete state.overrides[jid]
        else state.overrides[jid] = value
      } else throw new Error('Unknown target: ' + target)
      try { onChange({ target, on: value, jid }) } catch { /* a listener must never break the switch */ }
      await store?.touch()
      return api.status()
    },
    status() {
      const overrides = { ...state.overrides }
      return { dm: state.dm, groups: state.groups, overrides, exceptions: Object.keys(overrides).length }
    },
    flush: () => store?.flush(),
  }
  return api
}
