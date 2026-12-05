import { PROVIDER_VERSION } from './whatsapp-capabilities.js'

/**
 * Compatibility classification. When something does not fit, the report names the component that needs
 * attention so an administrator knows whether a node update is enough:
 *   node      - the node/pack itself must be updated
 *   provider  - the Aharane provider (capability layer) is older than the node requires
 *   baileys   - the installed Baileys dependency is outside the supported range
 *   backend   - the full Aharane backend release is older than required
 */
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/
const parse = value => {
  const match = SEMVER.exec(String(value || '').trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}
const compare = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0 }

/** Minimal semver range support: >=, >, <=, <, =, ^, ~ and exact, space separated (AND). */
export function satisfiesRange(version, range) {
  const current = parse(version)
  if (!current) return false
  const clauses = String(range || '').trim().split(/\s+/).filter(Boolean)
  if (!clauses.length) return true
  return clauses.every(clause => {
    const match = /^(>=|<=|>|<|=|\^|~)?(\d+\.\d+\.\d+)$/.exec(clause)
    if (!match) throw new Error('Unsupported version range: ' + clause.slice(0, 40))
    const target = parse(match[2])
    const order = compare(current, target)
    switch (match[1]) {
      case '>=': return order >= 0
      case '>': return order > 0
      case '<=': return order <= 0
      case '<': return order < 0
      case '^': return order >= 0 && (target[0] > 0 ? current[0] === target[0] : current[1] === target[1])
      case '~': return order >= 0 && current[0] === target[0] && current[1] === target[1]
      default: return order === 0
    }
  })
}

export function validateRequires(requires) {
  if (requires == null) return {}
  if (typeof requires !== 'object' || Array.isArray(requires)) throw new Error('Pack "requires" must be an object.')
  const result = {}
  if (requires.provider != null) {
    if (!Number.isSafeInteger(requires.provider) || requires.provider < 1 || requires.provider > 1000) throw new Error('requires.provider must be a positive integer.')
    result.provider = requires.provider
  }
  for (const key of ['baileys', 'aharane']) {
    if (requires[key] == null) continue
    const range = String(requires[key]).slice(0, 80)
    satisfiesRange('0.0.0', range) // throws on malformed ranges
    result[key] = range
  }
  return result
}

/**
 * @param requires  pack-level requirements
 * @param engines   manifests (each may carry minProvider)
 * @param env       { providerVersion, baileysVersion, aharaneVersion }
 */
export function checkCompatibility({ requires = {}, engines = [] } = {}, env = {}) {
  const providerVersion = env.providerVersion ?? PROVIDER_VERSION
  const problems = []
  const need = Math.max(requires.provider || 1, ...engines.map(engine => engine.minProvider || 1))
  if (need > providerVersion) problems.push({ component: 'provider', message: 'Requires Aharane provider version ' + need + '; this server provides ' + providerVersion + '. Update the Aharane backend.' })
  if (requires.baileys && env.baileysVersion && !satisfiesRange(env.baileysVersion, requires.baileys)) {
    problems.push({ component: 'baileys', message: 'Requires Baileys ' + requires.baileys + '; installed version is ' + env.baileysVersion + '.' })
  }
  if (requires.aharane && env.aharaneVersion && !satisfiesRange(env.aharaneVersion, requires.aharane)) {
    problems.push({ component: 'backend', message: 'Requires Aharane ' + requires.aharane + '; this server is ' + env.aharaneVersion + '.' })
  }
  return { compatible: problems.length === 0, problems, components: [...new Set(problems.map(item => item.component))], providerVersion }
}
