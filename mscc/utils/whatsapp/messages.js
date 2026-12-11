import { normalizeMessageContent, proto } from '@itsliaaa/baileys'

export const normalizedContent = message => normalizeMessageContent(message) || message || {}

export function nativeFlowSelection(value) {
  if (!value || typeof value !== 'object') return ''

  const keys = [
    'id',
    'selectedId',
    'selected_id',
    'rowId',
    'row_id',
    'selectedRowId',
    'selected_row_id',
    'responseId',
    'response_id',
  ]

  for (const key of keys) {
    if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim()
  }

  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') {
      const nested = nativeFlowSelection(child)
      if (nested) return nested
    }
  }

  return ''
}

export function commandText(message) {
  const content = normalizedContent(message)

  const direct = String(
    content?.conversation ||
    content?.extendedTextMessage?.text ||
    content?.imageMessage?.caption ||
    content?.videoMessage?.caption ||
    content?.documentMessage?.caption ||
    content?.listResponseMessage?.singleSelectReply?.selectedRowId ||
    content?.buttonsResponseMessage?.selectedButtonId ||
    content?.templateButtonReplyMessage?.selectedId ||
    ''
  ).trim()

  if (direct) return direct

  const params = content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
  if (!params) return ''

  try {
    return nativeFlowSelection(JSON.parse(params))
  } catch {
    return ''
  }
}

export function contextInfo(message) {
  const content = normalizedContent(message)
  for (const value of Object.values(content || {})) {
    if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo
  }
  return null
}

export function quotedMessage(msg, context, chat) {
  if (!context?.stanzaId || !context?.quotedMessage) return null

  return {
    key: {
      remoteJid: context.remoteJid || chat || msg?.key?.remoteJid,
      id: context.stanzaId,
      participant: context.participant || undefined,
      fromMe: false,
    },
    message: context.quotedMessage,
  }
}

export const encodeMessage = msg =>
  Buffer.from(proto.WebMessageInfo.encode(msg).finish()).toString('base64')

export const decodeMessage = data =>
  proto.WebMessageInfo.decode(Buffer.from(data, 'base64'))

export function messageMedia(message) {
  const content = normalizedContent(message)

  for (const key of ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']) {
    if (content?.[key]) return { key, media: content[key] }
  }

  return null
}
