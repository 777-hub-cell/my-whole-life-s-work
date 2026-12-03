const fields = ['owner', 'bot', 'personal', 'commands', 'succeeded', 'failed', 'unknownOutbound', 'received']
const DAY = 86400000

function dateInZone(timeZone) {
  if (timeZone === 'UTC') return ts => new Date(ts).toISOString().slice(0, 10)
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    return ts => formatter.format(ts)
  } catch {
    throw Object.assign(new Error('Invalid reporting time zone.'), { status: 400 })
  }
}

function dayBoundary(day, dateAt, timeZone) {
  const instant = Date.parse(day)
  if (timeZone === 'UTC') return instant
  // Find the first UTC instant in this local date, including zones which
  // advance their clocks at midnight. A missing civil day has zero duration.
  let lo = instant - 2 * DAY, hi = instant + 2 * DAY
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (dateAt(mid) < day) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function reportWindow({ month = '', period = 'month', account = 'all', now = Date.now(), timeZone = 'UTC' } = {}) {
  if (!['all', 'private', 'public'].includes(account)) throw Object.assign(new Error('Invalid reporting account.'), { status: 400 })
  if (!['month', 'last30'].includes(period)) throw Object.assign(new Error('Invalid reporting period.'), { status: 400 })
  if (typeof timeZone !== 'string' || !timeZone || timeZone.length > 100) throw Object.assign(new Error('Invalid reporting time zone.'), { status: 400 })
  const dateAt = dateInZone(timeZone), today = dateAt(now)
  const selected = month || today.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected) || selected < '2000-01' || selected > today.slice(0, 7)) throw Object.assign(new Error('Choose a valid historical month.'), { status: 400 })
  const calendarStart = period === 'last30' ? Date.parse(today) - 29 * DAY : Date.parse(selected + '-01')
  const calendarEnd = period === 'last30' ? Date.parse(today) + DAY : Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 1)
  const days = Array.from({ length: (calendarEnd - calendarStart) / DAY }, (_, i) => ({
    date: new Date(calendarStart + i * DAY).toISOString().slice(0, 10),
    ...Object.fromEntries(fields.map(key => [key, 0])),
  }))
  return {
    account, period, now, selected, timeZone, dateAt, days,
    start: dayBoundary(days[0].date, dateAt, timeZone), end: dayBoundary(new Date(calendarEnd).toISOString().slice(0, 10), dateAt, timeZone),
  }
}

export function finishReport(window, availableSince, months) {
  const { account, period, selected, timeZone, start, end, days } = window
  return {
    timeZone, period, month: selected, account, start: new Date(start).toISOString(), end: new Date(end).toISOString(),
    availableSince: availableSince === null ? null : new Date(availableSince).toISOString(),
    availableMonths: [...months].sort().reverse(), days,
    totals: Object.fromEntries(fields.map(key => [key, days.reduce((sum, day) => sum + day[key], 0)])),
    provenanceNote: 'Owner and bot attribution is recorded for messages sent through Aharane. Earlier and other-device outbound messages remain unclassified. Command outcomes are recorded from this version onwards.',
  }
}

export function aggregateMessageActivity(records, options) {
  const window = reportWindow(options), { account, start, end, now, dateAt, days } = window
  const byDay = new Map(days.map(day => [day.date, day])), seen = new Set(), months = new Set()
  let availableSince = null
  for (const record of records) {
    if (account !== 'all' && record.accountId !== account) continue
    const ts = Number(record.timestamp), key = record.accountId + '|' + record.jid + '|' + record.id
    if (!record.id || !Number.isFinite(ts) || ts <= 0 || ts > now || seen.has(key) || record.system) continue
    const date = dateAt(ts)
    seen.add(key); months.add(date.slice(0, 7))
    if (availableSince === null || ts < availableSince) availableSince = ts
    if (ts < start || ts >= end) continue
    const day = byDay.get(date)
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
  return finishReport(window, availableSince, months)
}
