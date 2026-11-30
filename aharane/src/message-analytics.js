/** Real, deduplicated activity. Never infer who authored legacy outbound rows. */
export function aggregateMessageActivity(records, { month = '', period = 'month', account = 'all', now = Date.now() } = {}) {
  if (!['all', 'private', 'public'].includes(account)) throw Object.assign(new Error('Invalid reporting account.'), { status: 400 })
  if (!['month', 'last30'].includes(period)) throw Object.assign(new Error('Invalid reporting period.'), { status: 400 })
  const today = new Date(now).toISOString().slice(0, 10)
  const selected = month || today.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected) || selected < '2000-01' || selected > today.slice(0, 7)) throw Object.assign(new Error('Choose a valid historical month.'), { status: 400 })
  const start = period === 'last30' ? Date.parse(today) - 29 * 86400000 : Date.parse(selected + '-01')
  const end = period === 'last30' ? Date.parse(today) + 86400000 : Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 1)
  const fields = ['owner', 'bot', 'personal', 'commands', 'succeeded', 'failed', 'unknownOutbound', 'received']
  const days = Array.from({ length: Math.round((end - start) / 86400000) }, (_, i) => ({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), ...Object.fromEntries(fields.map(key => [key, 0])) }))
  const seen = new Set(), months = new Set()
  let availableSince = null
  for (const record of records) {
    if (account !== 'all' && record.accountId !== account) continue
    const ts = Number(record.timestamp), key = record.accountId + '|' + record.jid + '|' + record.id
    if (!record.id || !Number.isFinite(ts) || ts <= 0 || ts > now || seen.has(key) || record.system) continue
    seen.add(key); months.add(new Date(ts).toISOString().slice(0, 7))
    if (availableSince === null || ts < availableSince) availableSince = ts
    if (ts < start || ts >= end) continue
    const day = days[Math.floor((ts - start) / 86400000)]
    const invocation = record.commandInvocation === true || Boolean(record.commandOutcome)
    if (invocation) {
      day.commands++
      if (record.commandOutcome === 'succeeded') day.succeeded++
      if (record.commandOutcome === 'failed') day.failed++
    }
    if (record.fromMe) {
      if (record.origin === 'owner') { day.owner++; if (!invocation) day.personal++ }
      else if (record.origin === 'bot') day.bot++
      else day.unknownOutbound++
    } else day.received++
  }
  return { timeZone: 'UTC', period, month: selected, account, start: new Date(start).toISOString(), end: new Date(end).toISOString(), availableSince: availableSince ? new Date(availableSince).toISOString() : null, availableMonths: [...months].sort().reverse(), days, totals: Object.fromEntries(fields.map(key => [key, days.reduce((sum, day) => sum + day[key], 0)])), provenanceNote: 'Owner and bot attribution is recorded for messages sent through Aharane. Earlier and other-device outbound messages remain unclassified. Command outcomes are recorded from this version onwards.' }
}
