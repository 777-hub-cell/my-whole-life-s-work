import { ADMIN_AUTH_FILE, ADMIN_TOKEN, scryptAsync } from './config.js'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Admin sign-in: token, password and session-cookie checks and the requireAdmin guard.
export function createAdminAuth(ctx) {
  function tokenMatches(candidate) {
    const supplied = Buffer.from(String(candidate || ''))
    const expected = Buffer.from(ADMIN_TOKEN)
    return supplied.length === expected.length && timingSafeEqual(supplied, expected)
  }

  const ADMIN_SESSION_COOKIE = 'aharane_admin_session'
  const ADMIN_SESSION_SECONDS = 30 * 24 * 60 * 60
  const adminLoginAttempts = new Map()

  function requestCookie(req, name) {
    const raw = String(req.headers?.cookie || '')
    for (const part of raw.split(';')) {
      const [key, ...value] = part.trim().split('=')
      if (key === name) {
        try { return decodeURIComponent(value.join('=')) } catch { return '' }
      }
    }
    return ''
  }

  function sameOriginRequest(req) {
    const origin = String(req.headers?.origin || req.get?.('origin') || '')
    const host = String(req.headers?.host || req.get?.('host') || '').toLowerCase()
    if (!origin || !host) return false
    try {
      const url = new URL(origin)
      const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
      return url.host.toLowerCase() === host && (url.protocol === 'https:' || (local && url.protocol === 'http:'))
    } catch { return false }
  }

  function allowAdminLogin(ip) {
    const now = Date.now(), windowMs = 15 * 60 * 1000
    const old = adminLoginAttempts.get(ip)
    const record = !old || now - old.startedAt >= windowMs ? { startedAt: now, count: 0 } : old
    record.count += 1
    adminLoginAttempts.set(ip, record)
    for (const [key, value] of adminLoginAttempts) if (now - value.startedAt >= windowMs) adminLoginAttempts.delete(key)
    return record.count <= 8
  }

  function validPassword(password) {
    const value = String(password || '')
    const bytes = Buffer.byteLength(value, 'utf8')
    return bytes >= 12 && bytes <= 128 && !value.includes('\0')
  }

  async function passwordDigest(password, salt) {
    return await scryptAsync(String(password), Buffer.from(salt, 'base64url'), 64, {
      N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
    })
  }

  async function makePasswordRecord(password) {
    const salt = randomBytes(16).toString('base64url')
    const passwordHash = (await passwordDigest(password, salt)).toString('base64url')
    return {
      passwordHash,
      salt,
      sessionKey: randomBytes(32).toString('base64url'),
      passwordChangedAt: new Date().toISOString(),
    }
  }

  async function passwordMatches(password, auth) {
    if (!auth?.passwordHash || !auth?.salt || !validPassword(password)) return false
    const actual = await passwordDigest(password, auth.salt)
    const expected = Buffer.from(auth.passwordHash, 'base64url')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  function adminSessionSignature(expiry, auth) {
    const key = Buffer.from(String(auth?.sessionKey || ''), 'base64url')
    if (key.length !== 32) return ''
    return createHmac('sha256', key).update('aharane-admin-session-v2:' + String(expiry)).digest('base64url')
  }

  function adminSessionMatches(candidate, auth) {
    const parts = String(candidate || '').split('.')
    if (parts.length !== 2 || !auth?.sessionKey) return false
    const expiry = Number(parts[0]), now = Math.floor(Date.now() / 1000)
    if (!Number.isSafeInteger(expiry) || expiry <= now || expiry > now + ADMIN_SESSION_SECONDS + 60) return false
    const actual = Buffer.from(parts[1])
    const expected = Buffer.from(adminSessionSignature(parts[0], auth))
    return actual.length === expected.length && expected.length > 0 && timingSafeEqual(actual, expected)
  }

  function setAdminSessionCookie(res, auth) {
    const expiry = Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS
    const session = expiry + '.' + adminSessionSignature(expiry, auth)
    const cookie = ADMIN_SESSION_COOKIE + '=' + encodeURIComponent(session) +
      '; Path=/aharane/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + ADMIN_SESSION_SECONDS
    res.set('Set-Cookie', cookie)
    return expiry
  }

  function clearAdminSessionCookie(res) {
    res.set('Set-Cookie', ADMIN_SESSION_COOKIE + '=; Path=/aharane/; HttpOnly; Secure; SameSite=Strict; Max-Age=0')
  }

  async function requireAdmin(req, res, next) {
    try {
      const authorization = String(req.get('authorization') || '')
      const match = authorization.match(/^Bearer\s+(.+)$/i)
      const bearer = match?.[1] || ''
      const auth = await ctx.readJsonFile(ADMIN_AUTH_FILE)
      const cookieSession = adminSessionMatches(requestCookie(req, ADMIN_SESSION_COOKIE), auth)
      const bearerSession = adminSessionMatches(bearer, auth)
      // The install-time token is only a bootstrap credential. Once the owner
      // creates a Studio password, revoke that permanent bearer alternative.
      const adminBearer = !auth?.passwordHash && tokenMatches(bearer)
      if (!adminBearer && !bearerSession && !cookieSession) {
        res.status(401).json({ ok: false, error: 'Admin authentication required' })
        return
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
          !adminBearer && !bearerSession && !sameOriginRequest(req)) {
        res.status(403).json({ ok: false, error: 'Cross-origin requests are not allowed.' })
        return
      }
      next()
    } catch {
      res.status(500).json({ ok: false, error: 'Could not verify the admin session.' })
    }
  }

  return { ADMIN_SESSION_COOKIE, adminLoginAttempts, adminSessionMatches, allowAdminLogin, clearAdminSessionCookie, makePasswordRecord, passwordMatches, requestCookie, requireAdmin, sameOriginRequest, setAdminSessionCookie, tokenMatches, validPassword }
}
