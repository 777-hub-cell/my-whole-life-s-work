import { classifyMessage, quotedMessageOf } from './whatsapp-capabilities.js'

/**
 * Command Builder extensions: new WhatsApp event triggers, capability-backed nodes and pure data nodes.
 *
 * Everything here is declarative. Capability nodes map ports onto broker capabilities (the same ones the
 * SDK exposes), so a node in the palette and a line of custom-node code share one implementation and one
 * set of permission/ownership rules. Pure data nodes never touch WhatsApp or storage.
 */
const execIn = { id: 'in', label: 'In', type: 'exec' }
const execOut = { id: 'next', label: 'Next', type: 'exec' }
const failedOut = { id: 'failed', label: 'On error', type: 'exec' }
const errorOut = { id: 'error', label: 'Error text', type: 'string' }
const p = (id, label, type, extra = {}) => ({ id, label, type, ...extra })
const ports = (inputs, outputs) => ({ inputs, outputs })
/** Execution-flow node that can branch to "On error" instead of stopping the workflow. */
const flowPorts = (inputs, outputs) => ports([execIn, ...inputs], [execOut, failedOut, ...outputs, errorOut])
const yesNo = [{ id: 'yes', label: 'YES', type: 'exec' }, { id: 'no', label: 'NO', type: 'exec' }]

export const EVENT_TRIGGER_TYPES = Object.freeze(['trigger.message', 'trigger.reply', 'trigger.reaction', 'trigger.media'])
export const EXTENSION_TRIGGER_TYPES = Object.freeze([...EVENT_TRIGGER_TYPES.slice(1), 'trigger.workflowCall'])

const eventOutputs = extra => [execOut, p('messageText', 'Message text', 'string'), p('message', 'Original message', 'message'), p('sender', 'Sender JID', 'string'), p('chat', 'Chat JID', 'string'), ...extra]

/** Palette groups added to the built-in library. A group with an existing category name is merged. */
export const EXTENSION_GROUPS = Object.freeze([
  { category: 'Triggers and events', nodes: [
    { type: 'trigger.reply', name: 'Reply received', description: 'Start when someone replies to a message. The new message and the quoted original are separate outputs.', ports: ports([], eventOutputs([
      p('quoted', 'Quoted message', 'message'), p('quotedText', 'Quoted text', 'string'), p('hasQuotedMedia', 'Quoted has media', 'boolean'), p('quotedFromMe', 'Quoted is yours', 'boolean')])) },
    { type: 'trigger.reaction', name: 'Reaction received', description: 'Start when someone reacts to a message. Exposes the emoji and the message that was reacted to.', ports: ports([], [
      execOut, p('emoji', 'Emoji', 'string'), p('message', 'Reaction event', 'message'), p('reactedTo', 'Reacted-to message', 'message'), p('sender', 'Sender JID', 'string'), p('chat', 'Chat JID', 'string'), p('removed', 'Reaction removed', 'boolean')]) },
    { type: 'trigger.media', name: 'Media received', description: 'Start when a message with an image, video, audio, document or sticker arrives (View Once is never exposed).', ports: ports([], eventOutputs([
      p('mediaType', 'Media type', 'string'), p('mimeType', 'MIME type', 'string'), p('fileName', 'File name', 'string')])) },
    { type: 'trigger.workflowCall', name: 'Called by workflow', description: 'Start when another workflow calls this one. Makes this workflow a reusable component.', ports: ports([], [execOut, p('input', 'Input from caller', 'any'), p('message', 'Original message', 'message'), p('sender', 'Sender JID', 'string'), p('chat', 'Chat JID', 'string')]) },
  ] },
  { category: 'Message information', nodes: [
    { type: 'message.getQuoted', name: 'Get quoted message', description: 'Read the message another message replies to. Leave Message unconnected to use the triggering message.', ports: flowPorts([p('message', 'Message', 'message')], [
      p('quoted', 'Quoted message', 'message'), p('found', 'Found', 'boolean'), p('text', 'Quoted text', 'string'), p('hasMedia', 'Has media', 'boolean')]) },
    { type: 'message.describe', name: 'Describe message', description: 'Read type, text, sender and media details of any message reference.', ports: flowPorts([p('message', 'Message', 'message')], [
      p('type', 'Type', 'string'), p('text', 'Text', 'string'), p('sender', 'Sender JID', 'string'), p('fromMe', 'Sent by this account', 'boolean'), p('isGroup', 'In a group', 'boolean'),
      p('hasMedia', 'Has media', 'boolean'), p('mimeType', 'MIME type', 'string'), p('timestamp', 'Timestamp', 'number'), p('info', 'All details', 'json')]) },
  ] },
  { category: 'Messages', nodes: [
    { type: 'message.reactTo', name: 'React to a message', description: 'React with an emoji to any message reference, such as the quoted message.', ports: flowPorts([p('message', 'Message', 'message'), p('emoji', 'Emoji', 'string')], []) },
  ] },
  { category: 'Media and attachments', nodes: [
    { type: 'media.downloadMessage', name: 'Download message media', description: 'Download the media of a message (including a quoted one) into a media reference for later nodes.', ports: flowPorts([p('message', 'Message', 'message')], [
      p('media', 'Media', 'mediaRef'), p('mimeType', 'MIME type', 'string'), p('size', 'Size in bytes', 'number'), p('fileName', 'File name', 'string')]) },
    { type: 'media.sendRef', name: 'Send downloaded or saved media', description: 'Send a media reference, or saved media, to the chat that triggered this workflow.', ports: flowPorts([p('media', 'Media', 'mediaRef'), p('saved', 'Saved content', 'savedRef'), p('caption', 'Caption', 'string')], [p('sent', 'Sent message', 'message')]) },
  ] },
  { category: 'Saved content', nodes: [
    { type: 'content.save', name: 'Save content', description: 'Save text, JSON, downloaded media or a message\'s media into this account\'s storage.', ports: flowPorts([
      p('value', 'Value', 'any'), p('media', 'Media', 'mediaRef'), p('message', 'Message to save', 'message')], [p('saved', 'Saved content', 'savedRef'), p('id', 'Saved ID', 'string')]) },
    { type: 'content.get', name: 'Get saved content', description: 'Retrieve saved content by collection and key, or by ID.', ports: flowPorts([p('id', 'Saved ID', 'string')], [
      p('found', 'Found', 'boolean'), p('value', 'Value', 'any'), p('saved', 'Saved content', 'savedRef'), p('media', 'Media', 'mediaRef')]) },
    { type: 'content.list', name: 'List saved content', description: 'List saved items in a collection (newest first).', ports: flowPorts([], [p('items', 'Items', 'list'), p('total', 'Total', 'number')]) },
    { type: 'content.delete', name: 'Delete saved content', description: 'Delete a saved item by collection and key, or by ID.', ports: flowPorts([p('id', 'Saved ID', 'string')], [p('deleted', 'Deleted', 'boolean')]) },
  ] },
  { category: 'Contacts and chats', nodes: [
    { type: 'contact.getInfo', name: 'Get contact information', description: 'Resolve a contact\'s display name and phone number. Defaults to the sender.', ports: flowPorts([p('jid', 'Contact JID', 'string')], [p('name', 'Name', 'string'), p('phone', 'Phone number', 'string')]) },
  ] },
  { category: 'Workflows and data flow', nodes: [
    { type: 'flow.callWorkflow', name: 'Call workflow', description: 'Run another workflow of the same account that starts with "Called by workflow" and receive what it returns.', ports: flowPorts([p('input', 'Input', 'any')], [p('result', 'Returned data', 'any')]) },
    { type: 'flow.return', name: 'Return data', description: 'Finish this workflow and hand a value back to the workflow that called it.', ports: ports([execIn, p('value', 'Value', 'any')], []) },
  ] },
  { category: 'Data processing', nodes: [
    { type: 'data.jsonParse', name: 'Parse JSON', description: 'Convert JSON text into structured data.', ports: ports([p('text', 'JSON text', 'string')], [p('value', 'Value', 'any')]) },
    { type: 'data.jsonStringify', name: 'Convert to JSON text', description: 'Convert structured data into JSON text.', ports: ports([p('value', 'Value', 'any')], [p('text', 'JSON text', 'string')]) },
    { type: 'data.getPath', name: 'Read a field', description: 'Read a field from structured data using a path such as sender.name or items.0.', ports: ports([p('value', 'Data', 'any')], [p('result', 'Field value', 'any'), p('found', 'Found', 'boolean')]) },
    { type: 'data.template', name: 'Format text', description: 'Build text from a template using {{a}}, {{b}} and {{c}}.', ports: ports([p('a', 'A', 'any'), p('b', 'B', 'any'), p('c', 'C', 'any')], [p('text', 'Text', 'string')]) },
    { type: 'data.math', name: 'Calculate', description: 'Add, subtract, multiply, divide, remainder, minimum, maximum or round numbers.', ports: ports([p('a', 'A', 'number'), p('b', 'B', 'number')], [p('result', 'Result', 'number')]) },
    { type: 'data.textTransform', name: 'Transform text', description: 'Uppercase, lowercase, trim, reverse, take the first line, or measure text.', ports: ports([p('text', 'Text', 'string')], [p('result', 'Result', 'string'), p('length', 'Length', 'number')]) },
    { type: 'data.listItem', name: 'List item', description: 'Read one item from a list by position (0 is first; negative counts from the end).', ports: ports([p('list', 'List', 'list'), p('index', 'Position', 'number')], [p('item', 'Item', 'any'), p('count', 'Items in list', 'number')]) },
    { type: 'data.filterList', name: 'Filter list', description: 'Keep list items that contain, start with or end with some text, or drop empty items.', ports: ports([p('list', 'List', 'list'), p('text', 'Text', 'string')], [p('result', 'Filtered list', 'list'), p('count', 'Count', 'number')]) },
  ] },
  { category: 'Conditions and comparisons', nodes: [
    { type: 'condition.compare', name: 'Compare values', description: 'Compare two values: equal, not equal, greater, less, contains, starts with or ends with.', ports: ports([execIn, p('left', 'Left value', 'any'), p('right', 'Right value', 'any')], yesNo) },
    { type: 'condition.truthy', name: 'Has a value', description: 'YES when a value is present, true or non-zero.', ports: ports([execIn, p('value', 'Value', 'any')], yesNo) },
    { type: 'condition.messageType', name: 'Message type is', description: 'Branch on the type of a message (text, image, video, audio, document, sticker, ...).', ports: ports([execIn, p('message', 'Message', 'message')], yesNo) },
    { type: 'condition.hasQuoted', name: 'Message is a reply', description: 'YES when a message replies to another message.', ports: ports([execIn, p('message', 'Message', 'message')], yesNo) },
    { type: 'condition.isGroup', name: 'Is group chat', description: 'YES when the triggering chat is a group.', ports: ports([execIn], yesNo) },
    { type: 'condition.senderIs', name: 'Sender is', description: 'YES when the sender matches one of the listed phone numbers or JIDs.', ports: ports([execIn, p('sender', 'Sender', 'string')], yesNo) },
    { type: 'condition.timeWindow', name: 'Within time window', description: 'YES during chosen hours and weekdays, using a fixed UTC offset.', ports: ports([execIn], yesNo) },
  ] },
])

export const PURE_NODE_TYPES = new Set(['data.jsonParse', 'data.jsonStringify', 'data.getPath', 'data.template', 'data.math', 'data.textTransform', 'data.listItem', 'data.filterList'])
export const CONDITION_NODE_TYPES = new Set(['condition.compare', 'condition.truthy', 'condition.messageType', 'condition.hasQuoted', 'condition.isGroup', 'condition.senderIs', 'condition.timeWindow'])

/** Port types connect when equal, or when either side is the wildcard "any" (never for exec). */
export function typesCompatible(source, target) {
  if (source === target) return true
  if (source === 'exec' || target === 'exec') return false
  return source === 'any' || target === 'any'
}

/* ------------------------------------------------------------------ event classification */

/** Flags describing what an inbound message is, used by the event triggers. Pure and Baileys-agnostic. */
export function classifyEvent(message, ownJids = []) {
  const info = classifyMessage(message)
  const quoted = quotedMessageOf(message, ownJids)
  const quotedInfo = quoted ? classifyMessage(quoted) : null
  const reaction = info.type === 'reaction' ? info.content.reactionMessage : null
  return {
    reaction: Boolean(reaction), reply: Boolean(quoted) && !reaction,
    media: info.hasMedia && !info.viewOnce, mediaType: info.hasMedia && !info.viewOnce ? info.mediaType : '',
    mimeType: info.mimeType || '', fileName: info.fileName || '', text: info.text || '',
    emoji: reaction ? String(reaction.text || '').slice(0, 24) : '', reactionKey: reaction?.key || null,
    quoted, quotedText: quotedInfo ? quotedInfo.text : '', quotedHasMedia: Boolean(quotedInfo?.hasMedia), quotedFromMe: Boolean(quoted?.key?.fromMe),
    viewOnce: info.viewOnce === true,
  }
}

const csv = (value, max = 20) => (Array.isArray(value) ? value : String(value ?? '').split(/[,\n]+/)).map(item => String(item).trim().toLowerCase()).filter(Boolean).slice(0, max)
const flag = value => value === true || value === 'true' || value === 1 || value === '1'

/** Does this trigger accept this event? Returns { match, reason }. Existing Message received matches every inbound message. */
export function eventMatchesTrigger(trigger, event, flags) {
  const config = trigger.config || {}
  switch (trigger.type) {
    case 'trigger.message':
    case 'trigger.command': return { match: true }
    case 'trigger.workflowCall': return event.eventKind === 'call' ? { match: true } : { match: false, reason: 'This workflow only runs when another workflow calls it.' }
    case 'trigger.reply': {
      if (!flags.reply) return { match: false, reason: 'The message is not a reply.' }
      if (flag(config.onlyQuotedMedia) && !flags.quotedHasMedia) return { match: false, reason: 'The quoted message has no media.' }
      if (flag(config.onlyOnMyMessages) && !flags.quotedFromMe) return { match: false, reason: 'The quoted message was not sent by this account.' }
      return { match: true }
    }
    case 'trigger.reaction': {
      if (!flags.reaction) return { match: false, reason: 'The message is not a reaction.' }
      const wanted = csv(config.emojis)
      if (wanted.length && !wanted.includes(flags.emoji.toLowerCase())) return { match: false, reason: 'The reaction emoji is not in the allowed list.' }
      const mode = String(config.reactionAction || 'any')
      if (mode === 'added' && !flags.emoji) return { match: false, reason: 'The reaction was removed.' }
      if (mode === 'removed' && flags.emoji) return { match: false, reason: 'The reaction was added.' }
      if (flag(config.onlyOnMyMessages) && flags.reactionKey?.fromMe !== true) return { match: false, reason: 'The reacted-to message was not sent by this account.' }
      return { match: true }
    }
    case 'trigger.media': {
      if (!flags.media) return { match: false, reason: 'The message has no supported media.' }
      const types = csv(config.mediaTypes)
      if (types.length && !types.includes('any') && !types.includes(flags.mediaType)) return { match: false, reason: 'This media type is not selected.' }
      return { match: true }
    }
    default: return { match: false, reason: 'Not an event trigger.' }
  }
}

export function triggerOutputsFor(trigger, event, flags) {
  const base = { messageText: String(event.messageText || '').slice(0, 4000), message: event.message, sender: event.sender, chat: event.remoteJid }
  switch (trigger.type) {
    case 'trigger.reply': return { ...base, quoted: flags.quoted, quotedText: flags.quotedText.slice(0, 4000), hasQuotedMedia: flags.quotedHasMedia, quotedFromMe: flags.quotedFromMe }
    case 'trigger.reaction': {
      const key = flags.reactionKey
      const reactedTo = key?.id ? { key: { remoteJid: key.remoteJid || event.remoteJid, id: key.id, fromMe: key.fromMe === true, ...(key.participant ? { participant: key.participant } : {}) }, message: undefined } : null
      return { emoji: flags.emoji, message: event.message, reactedTo, sender: event.sender, chat: event.remoteJid, removed: flags.emoji === '' }
    }
    case 'trigger.media': return { ...base, mediaType: flags.mediaType, mimeType: flags.mimeType, fileName: flags.fileName }
    case 'trigger.workflowCall': return { input: event.triggerData === undefined ? null : event.triggerData, message: event.message, sender: event.sender, chat: event.remoteJid }
    default: return { ...base, arguments: event.rawArgs || '' }
  }
}

/* ------------------------------------------------------------------ capability-backed nodes */

/**
 * Maps a node type to a broker capability. `args` builds the capability arguments from the node's input values
 * (`input(socket)`, with message-typed values already converted to references) and config; `outputs` maps the
 * capability result onto output ports (`raw(description)` turns a message description back into a message).
 */
export const CAPABILITY_NODES = new Map([
  ['message.getQuoted', { capability: 'message.getQuoted', args: ({ input }) => ({ message: input('message') }),
    outputs: (r, { raw }) => ({ quoted: r.message ? raw(r.message) : undefined, found: r.found, text: r.message?.text || '', hasMedia: Boolean(r.message?.hasMedia) }) }],
  ['message.describe', { capability: 'message.describe', args: ({ input }) => ({ message: input('message') }),
    outputs: r => ({ type: r.type, text: r.text, sender: r.sender, fromMe: r.fromMe, isGroup: r.isGroup, hasMedia: r.hasMedia, mimeType: r.mimeType || '', timestamp: r.timestamp, info: r }) }],
  ['message.reactTo', { capability: 'message.react', args: ({ input }) => ({ message: input('message'), emoji: String(input('emoji') ?? '') }), outputs: () => ({}) }],
  ['media.downloadMessage', { capability: 'media.download', args: ({ input }) => ({ message: input('message') }),
    outputs: r => ({ media: r, mimeType: r.mimeType, size: r.size, fileName: r.fileName || '' }) }],
  ['media.sendRef', { capability: 'media.send', args: ({ input, config }) => ({ media: input('saved') || input('media'), caption: String(input('caption') ?? ''), kind: config.kind || undefined, voiceNote: flag(config.voiceNote), quote: flag(config.quote) }),
    outputs: (r, { raw }) => ({ sent: r.message ? raw(r.message) : { simulated: true } }) }],
  ['content.save', { capability: 'content.save', args: ({ input, config }) => {
    const media = input('media'), message = input('message'), value = input('value')
    const args = { collection: config.collection || 'default', key: config.key || undefined, tags: config.tags ? csv(config.tags, 8) : undefined }
    if (media) args.media = media
    else if (value !== undefined && value !== '') args.value = value
    else if (message) args.message = message
    else args.value = ''
    return args
  }, outputs: r => ({ saved: r, id: r.id || '' }) }],
  ['content.get', { capability: 'content.get', args: ({ input, config }) => ({ id: input('id') || undefined, collection: config.collection || 'default', key: config.key || undefined, loadMedia: true }),
    outputs: r => ({ found: Boolean(r.found), value: r.item?.value ?? '', saved: r.item || null, media: r.media || null }) }],
  ['content.list', { capability: 'content.list', args: ({ config }) => ({ collection: config.collection || undefined, limit: Number(config.limit) || 20, tag: config.tag || undefined }),
    outputs: r => ({ items: r.items || [], total: r.total || 0 }) }],
  ['content.delete', { capability: 'content.delete', args: ({ input, config }) => ({ id: input('id') || undefined, collection: config.collection || 'default', key: config.key || undefined }), outputs: r => ({ deleted: Boolean(r.deleted) }) }],
  ['contact.getInfo', { capability: 'contact.get', args: ({ input }) => ({ jid: input('jid') || undefined }), outputs: r => ({ name: r.name || '', phone: r.phone || '' }) }],
])

/* ------------------------------------------------------------------ pure data and condition nodes */

const MAX_TEXT = 4000
const toText = value => value == null ? '' : typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value)
function pathRead(value, path) {
  let current = value
  for (const key of String(path || '').split('.').filter(Boolean)) {
    if (current == null || typeof current !== 'object' || key === '__proto__' || key === 'constructor' || key === 'prototype') return { found: false, value: undefined }
    if (!Object.prototype.hasOwnProperty.call(current, key)) return { found: false, value: undefined }
    current = current[key]
  }
  return { found: true, value: current }
}

export function evaluatePureNode(type, input, config) {
  switch (type) {
    case 'data.jsonParse': {
      const text = toText(input('text'))
      if (text.length > 65536) throw new Error('JSON text is too large.')
      try { return { value: JSON.parse(text) } } catch { throw new Error('The text is not valid JSON.') }
    }
    case 'data.jsonStringify': return { text: toText(JSON.stringify(input('value') ?? null)).slice(0, 65536) }
    case 'data.getPath': {
      const value = input('value')
      const data = typeof value === 'string' ? (() => { try { return JSON.parse(value) } catch { return value } })() : value
      const found = pathRead(data, config.path)
      return { result: found.found ? found.value : '', found: found.found }
    }
    case 'data.template': {
      const scope = { a: input('a'), b: input('b'), c: input('c') }
      return { text: String(config.template || '').replace(/\{\{\s*([abc](?:\.[A-Za-z0-9_]+)*)\s*\}\}/g, (_all, path) => {
        const [head, ...rest] = path.split('.')
        const value = rest.length ? pathRead(scope[head], rest.join('.')).value : scope[head]
        return toText(value)
      }).slice(0, MAX_TEXT) }
    }
    case 'data.math': {
      const a = Number(input('a')), b = Number(input('b'))
      const op = String(config.operation || 'add')
      if (!Number.isFinite(a) || (!['round'].includes(op) && !Number.isFinite(b))) throw new Error('Calculate needs numeric values.')
      let result
      switch (op) {
        case 'add': result = a + b; break
        case 'subtract': result = a - b; break
        case 'multiply': result = a * b; break
        case 'divide': if (b === 0) throw new Error('Division by zero.'); result = a / b; break
        case 'remainder': if (b === 0) throw new Error('Division by zero.'); result = a % b; break
        case 'min': result = Math.min(a, b); break
        case 'max': result = Math.max(a, b); break
        case 'round': result = Number.isFinite(b) ? Number(a.toFixed(Math.max(0, Math.min(10, b)))) : Math.round(a); break
        default: throw new Error('Unsupported calculation.')
      }
      if (!Number.isFinite(result)) throw new Error('The calculation result is not a finite number.')
      return { result }
    }
    case 'data.textTransform': {
      const text = toText(input('text')).slice(0, MAX_TEXT)
      const op = String(config.operation || 'trim')
      const result = op === 'uppercase' ? text.toUpperCase() : op === 'lowercase' ? text.toLowerCase() : op === 'reverse' ? [...text].reverse().join('')
        : op === 'firstLine' ? text.split(/\r?\n/, 1)[0] : op === 'collapse' ? text.replace(/\s+/g, ' ').trim() : text.trim()
      return { result, length: [...text].length }
    }
    case 'data.listItem': {
      const list = input('list')
      if (!Array.isArray(list)) throw new Error('List item needs a list.')
      const index = Number(input('index') ?? config.index ?? 0)
      if (!Number.isInteger(index)) throw new Error('The list position must be a whole number.')
      const item = list[index < 0 ? list.length + index : index]
      return { item: item === undefined ? '' : item, count: list.length }
    }
    case 'data.filterList': {
      const list = input('list')
      if (!Array.isArray(list)) throw new Error('Filter list needs a list.')
      const needle = toText(input('text') ?? config.text).toLowerCase()
      const mode = String(config.mode || 'contains')
      const keep = item => {
        const text = toText(item).toLowerCase()
        return mode === 'nonEmpty' ? text.trim() !== '' : mode === 'startsWith' ? text.startsWith(needle) : mode === 'endsWith' ? text.endsWith(needle) : mode === 'excludes' ? !text.includes(needle) : text.includes(needle)
      }
      const result = list.slice(0, 100).filter(keep)
      return { result, count: result.length }
    }
    default: throw new Error('Unsupported data node.')
  }
}

const normalizePerson = value => String(value || '').replace(/@.*$/, '').replace(/[^0-9a-z]/gi, '').toLowerCase()

/** Returns true/false for YES/NO. `rawMessageOf(value)` returns a raw message from a node input. */
export function evaluateCondition(type, input, config, event, now = Date.now) {
  switch (type) {
    case 'condition.compare': {
      const left = input('left'), right = input('right'), op = String(config.operation || 'equals')
      const numeric = ['greater', 'less', 'greaterOrEqual', 'lessOrEqual'].includes(op)
      if (numeric) {
        const a = Number(left), b = Number(right)
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error('Numeric comparison needs two numbers.')
        return op === 'greater' ? a > b : op === 'less' ? a < b : op === 'greaterOrEqual' ? a >= b : a <= b
      }
      const a = toText(left), b = toText(right)
      return op === 'notEquals' ? a !== b : op === 'contains' ? a.toLowerCase().includes(b.toLowerCase()) : op === 'startsWith' ? a.toLowerCase().startsWith(b.toLowerCase()) : op === 'endsWith' ? a.toLowerCase().endsWith(b.toLowerCase()) : a === b
    }
    case 'condition.truthy': {
      const value = input('value')
      return Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? value.trim() !== '' && !['false', '0'].includes(value.trim().toLowerCase()) : Boolean(value)
    }
    case 'condition.messageType': {
      const raw = input('message')
      const types = csv(config.types)
      return types.length > 0 && types.includes(classifyMessage(raw).type)
    }
    case 'condition.hasQuoted': return Boolean(quotedMessageOf(input('message')))
    case 'condition.isGroup': return String(event.remoteJid || '').endsWith('@g.us')
    case 'condition.senderIs': {
      const sender = normalizePerson(input('sender') || event.sender)
      return Boolean(sender) && csv(config.senders, 50).map(normalizePerson).includes(sender)
    }
    case 'condition.timeWindow': {
      const offset = Number(config.utcOffsetMinutes ?? 0)
      if (!Number.isFinite(offset) || Math.abs(offset) > 14 * 60) throw new Error('The UTC offset must be within ±14 hours.')
      const local = new Date(now() + offset * 60000)
      const hour = local.getUTCHours()
      const start = Number(config.startHour ?? 0), end = Number(config.endHour ?? 24)
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > 24 || end < 0 || end > 24) throw new Error('Hours must be whole numbers from 0 to 24.')
      const inHours = start <= end ? hour >= start && hour < end : hour >= start || hour < end
      const days = csv(config.days)
      const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
      return inHours && (!days.length || days.includes(names[local.getUTCDay()]))
    }
    default: throw new Error('Unsupported condition.')
  }
}
