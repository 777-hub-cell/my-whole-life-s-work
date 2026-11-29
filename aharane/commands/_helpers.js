import { randomInt } from 'node:crypto'

export function requireText(value) {
  const text = String(value || '')
  if (!text.trim()) throw new Error('Provide the input shown in the usage example.')
  if (Buffer.byteLength(text, 'utf8') > 8192) throw new Error('Input must fit within 8 KiB.')
  return text
}
export function numbers(value, min = 1) {
  const parts = requireText(value).trim().split(/[\s,]+/)
  if (parts.length < min || parts.length > 1000) throw new Error('Provide ' + min + '–1000 finite numbers.')
  const values = parts.map(Number)
  if (!values.every(Number.isFinite)) throw new Error('Every value must be a finite number.')
  return values
}
export function integer(value, min, max) {
  const n = Number(requireText(value).trim())
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error('Expected an integer from ' + min + ' to ' + max + '.')
  return n
}
export function fields(value, count) {
  const parts = requireText(value).split('|').map(v => v.trim())
  if (parts.length !== count || parts.some(v => !v)) throw new Error('Separate the ' + count + ' required values with |.')
  return parts
}
export function isoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value)) throw new Error('Use an ISO date such as 2026-11-29 or 2026-11-29T10:00:00Z.')
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) throw new Error('Invalid calendar date.')
  return date
}
export function json(value) { return JSON.parse(requireText(value)) }
export function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return Math.abs(a)
}
export function textCommand(definition) {
  const operation = definition.execute
  const { execute, ...metadata } = definition
  return {
    allowGroups: true,
    category: 'tools',
    ...metadata,
    async run(context) {
      try {
        const result = await operation(requireText(context.rawArgs), context)
        if (typeof result === 'number' && !Number.isFinite(result)) throw new Error('Result exceeds the finite number range.')
        const output = typeof result === 'string' ? result : JSON.stringify(result)
        if (!output || output.length > 12000) throw new Error('Result is empty or exceeds the 12,000-character reply limit.')
        await context.reply(output)
      } catch (error) {
        if (!['Error', 'TypeError', 'SyntaxError', 'RangeError'].includes(error?.name)) throw error
        await context.reply('Cannot run ' + metadata.name + ': ' + String(error.message).slice(0, 220) + '\nUsage: ' + context.prefix + metadata.usage)
      }
    },
  }
}
export function randomChoice(values) { return values[randomInt(values.length)] }
