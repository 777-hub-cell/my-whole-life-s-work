// Fixed, trusted value conversions shared by Library operations and workflow nodes.
// This module never loads executable catalogue content.
export function convertTextToNumber(value) {
  const source = String(value ?? '').trim()
  if (!source) throw new Error('Cannot convert empty text to a number.')
  const number = Number(source)
  if (!Number.isFinite(number)) throw new Error('Text is not a finite number.')
  return number
}
export function convertTextToBoolean(value) {
  const source = String(value ?? '').trim().toLowerCase()
  if (['true', 't', 'yes', 'y', '1', 'on'].includes(source)) return true
  if (['false', 'f', 'no', 'n', '0', 'off'].includes(source)) return false
  throw new Error('Text must be true/false, yes/no, on/off or 1/0.')
}
export function convertTextToList(value, separator = ',') {
  const source = String(value ?? '')
  const delimiter = String(separator ?? '').trim() || ','
  const items = source.split(delimiter).map(item => item.trim()).filter(Boolean)
  if (items.length > 100) throw new Error('Text-to-list conversion is limited to 100 items.')
  return items
}
export const CONVERSION_OPERATIONS = Object.freeze(['value.toText', 'value.toNumber', 'value.toBoolean', 'value.toList'])
export function invokeLibraryConversion(operationId, inputs) {
  if (!CONVERSION_OPERATIONS.includes(operationId)) throw new Error('Unknown conversion operation.')
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs) ||
      Object.keys(inputs).some(key => !['value', 'separator'].includes(key))) throw new Error('Invalid conversion inputs.')
  if (operationId !== 'value.toList' && Object.hasOwn(inputs, 'separator')) throw new Error('Unexpected separator input.')
  if (operationId === 'value.toText') {
    if (typeof inputs.value !== 'number' || !Number.isFinite(inputs.value)) throw new Error('Number-to-text requires a finite number.')
    return { value: String(inputs.value) }
  }
  if (typeof inputs.value !== 'string' || inputs.value.length > 100000) throw new Error('Conversion requires bounded text.')
  if (operationId === 'value.toNumber') return { value: convertTextToNumber(inputs.value) }
  if (operationId === 'value.toBoolean') return { value: convertTextToBoolean(inputs.value) }
  if (inputs.separator != null && (typeof inputs.separator !== 'string' || inputs.separator.length > 100)) throw new Error('Invalid list separator.')
  return { value: convertTextToList(inputs.value, inputs.separator) }
}
