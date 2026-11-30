const DEFAULT_COOLDOWN_SECONDS = 1.2

/**
 * Rate-limit each sender's repeated use of the same command, not all commands
 * from that sender. A quick !ping followed by !wiki should not block either
 * command merely because they were sent close together.
 */
export function createCommandCooldown({
  now = () => Date.now(),
  getCooldownSeconds = () => DEFAULT_COOLDOWN_SECONDS,
  maxEntries = 500,
  staleAfterMs = 60_000,
} = {}) {
  if (typeof now !== 'function' || typeof getCooldownSeconds !== 'function') {
    throw new TypeError('Command cooldown clock and settings reader must be functions.')
  }

  const timestamps = new Map()

  return function allowCommand(accountId, senderIdentity, commandName) {
    const account = String(accountId || '').trim()
    const identity = String(senderIdentity || '').trim()
    const command = String(commandName || '').trim().toLowerCase()
    if (!account || !identity || !command) return false

    const current = Number(now())
    if (!Number.isFinite(current)) return false

    let suppliedCooldown
    try { suppliedCooldown = Number(getCooldownSeconds(account)) } catch { suppliedCooldown = DEFAULT_COOLDOWN_SECONDS }
    const cooldownMs = Number.isFinite(suppliedCooldown)
      ? Math.max(0, suppliedCooldown * 1000)
      : DEFAULT_COOLDOWN_SECONDS * 1000
    const key = JSON.stringify([account, identity, command])
    const previous = timestamps.get(key)

    if (cooldownMs > 0 && previous !== undefined && current - previous < cooldownMs) {
      return false
    }

    timestamps.set(key, current)
    if (timestamps.size > maxEntries) {
      for (const [entry, at] of timestamps) {
        if (current - at > staleAfterMs) timestamps.delete(entry)
      }
      while (timestamps.size > maxEntries) {
        const oldest = timestamps.keys().next().value
        if (oldest === undefined) break
        timestamps.delete(oldest)
      }
    }
    return true
  }
}
