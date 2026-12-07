import { ADMIN_AUTH_FILE, ADMIN_SETUP_CODE_FILE, logger } from '../config.js'
import { timingSafeEqual } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'

export function registerAuthRoutes(app, ctx) {
  const { adminLoginAttempts, allowAdminLogin, clearAdminSessionCookie, makePasswordRecord, passwordMatches, readJsonFile, requireAdmin, sameOriginRequest, setAdminSessionCookie, validPassword, writeJsonAtomic } = ctx

  app.get('/api/auth/status', async (_req, res) => {
    const auth = await readJsonFile(ADMIN_AUTH_FILE)
    res.json({ ok: true, setupRequired: !auth?.passwordHash })
  })

  app.post('/api/auth/setup', async (req, res) => {
    if (!sameOriginRequest(req)) return res.status(403).json({ ok: false, error: 'Cross-origin requests are not allowed.' })
    const ip = String(req.ip || 'unknown')
    if (!allowAdminLogin(ip)) return res.status(429).json({ ok: false, error: 'Too many setup attempts. Try again in 15 minutes.' })
    if (ctx.adminSetupInProgress) return res.status(409).json({ ok: false, error: 'Password setup is already in progress.' })
    ctx.adminSetupInProgress = true
    try {
      if (await readJsonFile(ADMIN_AUTH_FILE)) return res.status(409).json({ ok: false, error: 'A Studio password has already been created.' })
      const suppliedCode = String(req.body?.setupCode || '')
      const storedCode = await readFile(ADMIN_SETUP_CODE_FILE, 'utf8').catch(() => '')
      const supplied = Buffer.from(suppliedCode)
      const expected = Buffer.from(storedCode.trim())
      if (!storedCode || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return res.status(401).json({ ok: false, error: 'The one-time setup code was not accepted. Generate a fresh code on the server.' })
      }
      const password = String(req.body?.password || '')
      if (!validPassword(password)) return res.status(400).json({ ok: false, error: 'Choose a password between 12 and 128 bytes.' })
      const auth = await makePasswordRecord(password)
      await writeJsonAtomic(ADMIN_AUTH_FILE, auth)
      await rm(ADMIN_SETUP_CODE_FILE, { force: true })
      adminLoginAttempts.delete(ip)
      const expiresAt = setAdminSessionCookie(res, auth)
      res.json({ ok: true, expiresAt })
    } catch (error) {
      logger.error({ event: 'admin.password-setup-failed', error: String(error?.message || error) })
      res.status(500).json({ ok: false, error: 'Password setup failed. Generate a new one-time code if required.' })
    } finally {
      ctx.adminSetupInProgress = false
    }
  })

  app.post('/api/auth/login', async (req, res) => {
    if (!sameOriginRequest(req)) return res.status(403).json({ ok: false, error: 'Cross-origin requests are not allowed.' })
    const ip = String(req.ip || 'unknown')
    if (!allowAdminLogin(ip)) return res.status(429).json({ ok: false, error: 'Too many sign-in attempts. Try again in 15 minutes.' })
    try {
      const auth = await readJsonFile(ADMIN_AUTH_FILE)
      if (!auth?.passwordHash) return res.status(409).json({ ok: false, error: 'Create your Studio password first.' })
      if (!await passwordMatches(req.body?.password, auth)) return res.status(401).json({ ok: false, error: 'The Studio password was not accepted.' })
      adminLoginAttempts.delete(ip)
      const expiresAt = setAdminSessionCookie(res, auth)
      res.json({ ok: true, expiresAt })
    } catch {
      res.status(500).json({ ok: false, error: 'Could not sign in right now.' })
    }
  })

  app.post('/api/auth/change-password', requireAdmin, async (req, res) => {
    if (!sameOriginRequest(req)) return res.status(403).json({ ok: false, error: 'Cross-origin requests are not allowed.' })
    try {
      const auth = await readJsonFile(ADMIN_AUTH_FILE)
      if (!await passwordMatches(req.body?.currentPassword, auth)) return res.status(401).json({ ok: false, error: 'Your current password was not accepted.' })
      const newPassword = String(req.body?.newPassword || '')
      if (!validPassword(newPassword)) return res.status(400).json({ ok: false, error: 'Choose a new password between 12 and 128 bytes.' })
      const updated = await makePasswordRecord(newPassword)
      await writeJsonAtomic(ADMIN_AUTH_FILE, updated)
      const expiresAt = setAdminSessionCookie(res, updated)
      res.json({ ok: true, expiresAt })
    } catch (error) {
      logger.error({ event: 'admin.password-change-failed', error: String(error?.message || error) })
      res.status(500).json({ ok: false, error: 'Could not change the Studio password.' })
    }
  })

  app.post('/api/auth/logout', (req, res) => {
    if (!sameOriginRequest(req)) return res.status(403).json({ ok: false, error: 'Cross-origin requests are not allowed.' })
    clearAdminSessionCookie(res)
    res.json({ ok: true })
  })
}
