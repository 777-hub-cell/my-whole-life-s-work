const SESSION_COOKIE = 'aharane_cc_session'
const UPSTREAM_SESSION_COOKIE = 'aharane_admin_session'
const SESSION_MAX_AGE = 60 * 60 * 12

const ROUTES = new Map([
  ['status', '/api/status'],
  ['studio/snapshot', '/api/studio/snapshot'],
  ['owners', '/api/owners'],
  ['env', '/api/env'],
  ['metrics', '/api/metrics'],
  ['analytics/messages', '/api/analytics/messages'],
  ['commands/catalog', '/api/commands/catalog'],
  ['activity', '/api/activity'],
  ['storage', '/api/storage'],
  ['chat-appearance', '/api/chat-appearance'],
  ['chat-appearance/wallpaper', '/api/chat-appearance/wallpaper'],
  ['chat-appearance/wallpaper/remove', '/api/chat-appearance/wallpaper'],
  ['update/status', '/api/update/status'],
  ['files/packages', '/api/files/packages'],
  ['files/packages/remove', '/api/files/packages/remove'],
  ['files/tree', '/api/files/tree'],
  ['files/preview', '/api/files/preview'],
  ['files/content', '/api/files/content'],
  ['files', '/api/files'],
  ['files/delete', '/api/files/delete'],
  ['files/move', '/api/files/move'],
  ['files/rename', '/api/files/rename'],
  ['files/export', '/api/files/export'],
  ['files/apply', '/api/files/apply'],
  ['files/recover', '/api/files/recover'],
  ['files/discard', '/api/files/discard'],
  ['files/draft-status', '/api/files/draft-status'],
  ['update/upload/start', '/api/update/upload/start'],
  ['update/upload/chunk', '/api/update/upload/chunk'],
  ['update/validate', '/api/update/validate'],
  ['update/deploy', '/api/update/deploy'],
  ['pair-code', '/api/pair-code'],
])

const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE'])
const SAFE_SEGMENT = /^[A-Za-z0-9@._-]{1,180}$/

export function resolveUpstreamPath(route, method = 'GET') {
  const verb = String(method).toUpperCase()
  if (!METHODS.has(verb) || typeof route !== 'string' || !route || route.includes('\\') || route.includes('..')) return null
  const fixed = ROUTES.get(route)
  if (fixed) return fixed

  // Dynamic routes are deliberately restricted to API families already implemented
  // by Aharane. Never accept an arbitrary path from the browser as an upstream URL.
  const parts = route.split('/')
  if (parts.some(part => !SAFE_SEGMENT.test(part))) return null

  if (route === 'auth/status' && verb === 'GET') return '/api/auth/status'
  if (['auth/setup', 'auth/login', 'auth/change-password', 'auth/logout'].includes(route) &&
      ['POST'].includes(verb)) return '/api/' + route

  if (parts[0] === 'visual-commands') {
    if (parts.length === 1) return ['GET', 'POST'].includes(verb) ? '/api/' + route : null
    if (parts.length === 2) return ['PUT', 'DELETE', 'GET'].includes(verb) ? '/api/' + route : null
    if (parts.length === 3 && ['test', 'export', 'revisions'].includes(parts[2])) {
      const allowed = parts[2] === 'test' ? verb === 'POST' : verb === 'GET'
      return allowed ? '/api/' + route : null
    }
    if (parts.length === 4 && parts[2] === 'revisions' && /^\d+$/.test(parts[3]) && verb === 'GET') return '/api/' + route
    return null
  }

  if (parts[0] === 'custom-nodes') {
    if (parts.length === 1) return ['GET', 'POST'].includes(verb) ? '/api/' + route : null
    if (parts.length === 2 && ['DELETE'].includes(verb)) return '/api/' + route
    return null
  }

  if (parts[0] === 'engines') {
    if (parts.length === 1) return ['GET', 'POST'].includes(verb) ? '/api/' + route : null
    if (parts.length === 2) return ['GET', 'PUT', 'DELETE'].includes(verb) ? '/api/' + route : null
    if (parts.length === 3 && ['capabilities', 'run', 'revisions'].includes(parts[2])) {
      const allowed = parts[2] === 'run' ? verb === 'POST' : verb === 'GET'
      return allowed ? '/api/' + route : null
    }
    if (parts.length === 4 && parts[2] === 'revisions' && /^\d+$/.test(parts[3]) && verb === 'GET') return '/api/' + route
    return null
  }

  if (parts[0] === 'accounts' && parts.length === 3 &&
      ['private', 'public'].includes(parts[1]) &&
      ['pair-code', 'qr', 'cancel-pairing', 'repair', 'reconnect', 'stop'].includes(parts[2]) &&
      ['GET', 'POST'].includes(verb)) return '/api/' + route

  if (parts[0] === 'chats' && parts.length >= 2 && parts.length <= 8 &&
      ['private', 'public'].includes(parts[1])) return '/api/' + route

  if (parts[0] === 'schedules' && parts.length <= 3 &&
      parts.slice(1).every(part => SAFE_SEGMENT.test(part))) return '/api/' + route

  return null
}

export function isPublicRoute(route, method = 'GET') {
  const verb = String(method).toUpperCase()
  return (route === 'auth/status' && verb === 'GET') ||
    (['auth/setup', 'auth/login', 'auth/logout'].includes(route) && verb === 'POST')
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.end(JSON.stringify(payload))
}

function sendUpstream(res, result) {
  res.statusCode = result.status
  res.setHeader('Content-Type', result.contentType || 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.end(result.text)
}

function sameOrigin(req) {
  const origin = req.headers.origin
  const host = String(req.headers.host || '').toLowerCase()
  if (!origin || !host) return false
  try {
    const parsed = new URL(origin)
    const expectedProtocol = host.startsWith('localhost:') || host.startsWith('127.0.0.1:') ? 'http:' : 'https:'
    return parsed.host.toLowerCase() === host && parsed.protocol === expectedProtocol
  } catch { return false }
}

function getCookie(req, name) {
  const raw = String(req.headers.cookie || '')
  for (const part of raw.split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key === name) {
      try { return decodeURIComponent(value.join('=')) } catch { return '' }
    }
  }
  return ''
}

function setSessionCookie(res, token, kind = 'bootstrap') {
  const value = (kind === 'password' ? 's:' : 'b:') + String(token || '')
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_MAX_AGE}`)
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`)
}

function readSession(req) {
  const stored = getCookie(req, SESSION_COOKIE)
  if (!stored) return null
  if (stored.startsWith('s:')) return { kind: 'password', token: stored.slice(2) }
  if (stored.startsWith('b:')) return { kind: 'bootstrap', token: stored.slice(2) }
  // Existing sessions created by the earlier proxy are bootstrap bearer tokens.
  return { kind: 'bootstrap', token: stored }
}

function sessionFromSetCookie(headers) {
  const values = typeof headers?.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers?.get?.('set-cookie') || '']
  for (const value of values) {
    const first = String(value).split(';', 1)[0]
    const prefix = UPSTREAM_SESSION_COOKIE + '='
    if (first.startsWith(prefix)) {
      try { return decodeURIComponent(first.slice(prefix.length)) } catch { return first.slice(prefix.length) }
    }
  }
  return ''
}

function getUpstream() {
  const raw = String(process.env.AHARANE_API_UPSTREAM || '').trim()
  if (!raw) throw new Error('The secure Aharane API upstream has not been configured for this Vercel project.')
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('AHARANE_API_UPSTREAM must be an HTTPS origin without credentials or a path.')
  }
  const clientId = String(process.env.AHARANE_API_ACCESS_CLIENT_ID || '')
  const clientSecret = String(process.env.AHARANE_API_ACCESS_CLIENT_SECRET || '')
  if (Boolean(clientId) !== Boolean(clientSecret)) throw new Error('Both Cloudflare Access service-token variables must be configured, or neither.')
  return { url, clientId, clientSecret }
}

async function readRequestBody(req) {
  const contentType = String(req.headers['content-type'] || '').toLowerCase()
  const isJson = contentType.includes('application/json') || contentType.includes('+json')
  const limit = isJson ? 2 * 1024 * 1024 : 24 * 1024 * 1024
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += bytes.length
    if (total > limit) {
      const error = new Error('The request body exceeds the allowed upload size.')
      error.statusCode = 413
      throw error
    }
    chunks.push(bytes)
  }
  if (!total) return undefined
  const body = Buffer.concat(chunks)
  if (isJson) {
    try { return JSON.parse(body.toString('utf8')) }
    catch {
      const error = new Error('The request contains invalid JSON.')
      error.statusCode = 400
      throw error
    }
  }
  return body
}

async function upstreamRequest(path, session, body, method = 'GET', search = '', requestHeaders = {}) {
  const { url, clientId, clientSecret } = getUpstream()
  const binaryBody = Buffer.isBuffer(body) || body instanceof Uint8Array
  const headers = {
    Accept: 'application/json',
    Origin: url.origin,
    'ngrok-skip-browser-warning': '1',
  }
  if (session?.kind === 'password') {
    headers.Cookie = UPSTREAM_SESSION_COOKIE + '=' + encodeURIComponent(session.token)
  } else if (session?.token) {
    headers.Authorization = 'Bearer ' + session.token
  }
  if (body !== undefined) {
    headers['Content-Type'] = binaryBody
      ? String(requestHeaders['content-type'] || 'application/octet-stream')
      : 'application/json'
  }
  for (const name of ['x-media-type', 'x-file-name', 'x-caption', 'x-voice-note', 'x-duration-seconds', 'x-client-message-id']) {
    const value = requestHeaders[name]
    if (value !== undefined) headers[name] = String(value)
  }
  if (clientId && clientSecret) {
    headers['CF-Access-Client-Id'] = clientId
    headers['CF-Access-Client-Secret'] = clientSecret
  }
  const target = new URL('/aharane' + path + search, url.origin)
  const response = await fetch(target, {
    method,
    headers,
    body: body === undefined ? undefined : binaryBody ? body : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()
  return {
    status: response.status,
    text,
    contentType: response.headers.get('content-type') || 'application/json; charset=utf-8',
    passwordSession: sessionFromSetCookie(response.headers),
  }
}
export const config = {
  api: {
    bodyParser: false,
    responseLimit: false,
  },
  maxDuration: 60,
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const method = String(req.method || '').toUpperCase()
  if (!METHODS.has(method)) {
    res.setHeader('Allow', 'GET, POST, PUT, DELETE')
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
  }

  const routeParts = Array.isArray(req.query.path) ? req.query.path : [req.query.path].filter(Boolean)
  const route = routeParts.join('/')
  if (!route || route.includes('..') || route.includes('\\')) {
    return sendJson(res, 404, { ok: false, error: 'Not found.' })
  }
  if (method !== 'GET' && !sameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: 'Cross-origin requests are not allowed.' })
  }

  let requestBody
  if (method !== 'GET') {
    try { requestBody = await readRequestBody(req) }
    catch (error) { return sendJson(res, error.statusCode || 400, { ok: false, error: error.message || 'Could not read the request body.' }) }
    if (requestBody === undefined) return sendJson(res, 400, { ok: false, error: 'A request body is required.' })
  }

  if (route === 'login' && method === 'POST') {
    const token = String(requestBody?.token || '')
    if (token.length < 32 || token.length > 512) return sendJson(res, 400, { ok: false, error: 'Enter a valid Aharane admin token.' })
    try {
      const verified = await upstreamRequest('/api/status', { kind: 'bootstrap', token })
      if (verified.status !== 200) return sendJson(res, 401, { ok: false, error: 'The Aharane admin token was rejected or the API could not be reached.' })
      setSessionCookie(res, token, 'bootstrap')
      return sendJson(res, 200, { ok: true })
    } catch (error) {
      return sendJson(res, 503, { ok: false, error: error.message || 'Aharane is not reachable.' })
    }
  }

  if (route === 'logout' && method === 'POST') {
    clearSessionCookie(res)
    return sendJson(res, 200, { ok: true })
  }

  const upstreamPath = resolveUpstreamPath(route, method)
  if (!upstreamPath) return sendJson(res, 404, { ok: false, error: 'This control-centre action is not available.' })

  const publicRoute = isPublicRoute(route, method)
  const session = readSession(req)
  if (!publicRoute && route !== 'auth/logout' && (!session?.token || session.token.length < 32 || session.token.length > 512)) {
    return sendJson(res, 401, { ok: false, error: 'Sign in to Aharane again.' })
  }
  try {
    const requestUrl = new URL(req.url || '/', 'https://aharane-control-centre.invalid')
    const result = await upstreamRequest(upstreamPath, publicRoute ? null : session, requestBody, method, requestUrl.search, req.headers)

    if (route === 'auth/logout') {
      clearSessionCookie(res)
      return sendUpstream(res, result)
    }
    if (['auth/setup', 'auth/login'].includes(route) && method === 'POST' && result.status >= 200 && result.status < 300) {
      if (!result.passwordSession) {
        return sendJson(res, 502, { ok: false, error: 'Aharane did not return a valid Studio session.' })
      }
      setSessionCookie(res, result.passwordSession, 'password')
    } else if (route === 'auth/change-password' && result.status >= 200 && result.status < 300) {
      if (!result.passwordSession) {
        return sendJson(res, 502, { ok: false, error: 'The password changed, but the renewed session was not returned. Sign in again.' })
      }
      setSessionCookie(res, result.passwordSession, 'password')
    }
    return sendUpstream(res, result)
  } catch {
    return sendJson(res, 502, { ok: false, error: 'The Aharane API is temporarily unavailable.' })
  }
}
