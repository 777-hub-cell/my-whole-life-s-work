import { availableParallelism, totalmem } from 'node:os'

const MIB = 1024 * 1024
const profiles = {
  constrained: { concurrency: 1, backlog: 8, writes: 256, mediaMiB: 24, rowCacheMiB: 24 },
  standard: { concurrency: 2, backlog: 24, writes: 1024, mediaMiB: 24, rowCacheMiB: 96 },
  performance: { concurrency: 4, backlog: 64, writes: 2048, mediaMiB: 48, rowCacheMiB: 256 },
}

function integer(env, key, fallback, max) {
  if (!env[key]) return fallback
  const value = Number(env[key])
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new RangeError(key + ' must be an integer between 1 and ' + max)
  }
  return value
}

export function resourceProfile({ env = process.env, memory = Math.min(totalmem(), process.constrainedMemory() || Infinity), cpus = availableParallelism() } = {}) {
  const automatic = memory <= 1280 * MIB ? 'constrained' : memory < 4096 * MIB ? 'standard' : 'performance'
  const name = env.AHARANE_RESOURCE_PROFILE || 'auto'
  if (!['auto', 'custom', ...Object.keys(profiles)].includes(name)) throw new RangeError('Unknown AHARANE_RESOURCE_PROFILE')
  const effective = name === 'auto' || name === 'custom' ? automatic : name
  const defaults = profiles[effective]
  return {
    profile: name, effectiveProfile: effective, detectedMemoryBytes: memory, availableCPUs: cpus,
    mediaConcurrency: integer(env, 'AHARANE_MEDIA_CONCURRENCY', Math.min(defaults.concurrency, cpus), 16),
    mediaBacklog: integer(env, 'AHARANE_MEDIA_QUEUE', defaults.backlog, 512),
    writeBacklog: integer(env, 'AHARANE_WRITE_QUEUE', defaults.writes, 16384),
    maxMediaBytes: integer(env, 'AHARANE_MEDIA_MAX_MIB', defaults.mediaMiB, 128) * MIB,
    rowCacheBytes: integer(env, 'AHARANE_ROW_CACHE_MIB', defaults.rowCacheMiB, 2048) * MIB,
  }
}
