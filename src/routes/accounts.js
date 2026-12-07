import { APP_NAME, DATA_DIR, OWNER_CONFIG_FILE, PROCESS_STARTED_AT } from '../config.js'
import { normalizeOwnerConfig, saveOwnerConfig } from '../owner-config.js'
import { normalizePhone, senderNumberFromJid } from '../policy.js'
import { join } from 'node:path'

export function registerAccountRoutes(app, ctx) {
  const { currentBotVersion, currentUpdateState, publishStudioEvent, requireAdmin, studioRuntimeSnapshot } = ctx

  app.get('/api/status', requireAdmin, (_req, res) => {
    res.json({
      ok: true,
      service: APP_NAME,
      ...studioRuntimeSnapshot(),
    })
  })
  app.get('/api/studio/snapshot', requireAdmin, async (_req, res) => {
    res.json({
      ok: true,
      service: APP_NAME,
      runtime: studioRuntimeSnapshot(),
      currentVersion: await currentBotVersion(),
      update: await currentUpdateState(),
      serverTime: new Date().toISOString(),
      chatStorage: ctx.chatStorageEnabled !== false,
      processStartedAt: new Date(PROCESS_STARTED_AT).toISOString(),
      uptimeSeconds: Math.max(0, Math.floor((Date.now() - PROCESS_STARTED_AT) / 1000)),
    })
  })
  app.get('/api/accounts', requireAdmin, (_req, res) => {
    res.json({ ok: true, ...studioRuntimeSnapshot() })
  })
  app.get('/api/owners', requireAdmin, (_req, res) => {
    res.json({ ok: true, owners: ctx.ownerConfig })
  })
  app.put('/api/owners', requireAdmin, async (req, res) => {
    try {
      const next = normalizeOwnerConfig({
        privateOwnerNumber: req.body?.privateOwnerNumber ?? req.body?.ownerNumber ?? ctx.ownerConfig.privateOwnerNumber,
        publicOwnerNumber: req.body?.publicOwnerNumber ?? ctx.ownerConfig.publicOwnerNumber,
        publicBotNumber: req.body?.publicBotNumber ?? ctx.ownerConfig.publicBotNumber,
      })
      // Only the Private Owner must match the paired Private identity.
      // Public Owner is independently configurable and may equal its bot identity.
      const privateSession = ctx.accountRuntime.get('private')
      const publicSession = ctx.accountRuntime.get('public')
      const privateOwnNumber = senderNumberFromJid(
        privateSession.socket?.user?.id || privateSession.auth?.state?.creds?.me?.id || ''
      )
      const publicBotNumber = senderNumberFromJid(
        publicSession.socket?.user?.id || publicSession.auth?.state?.creds?.me?.id || ''
      )
      if (next.privateOwnerNumber && privateOwnNumber && next.privateOwnerNumber !== privateOwnNumber) {
        return res.status(409).json({ ok: false, error: 'Owner number must match the phone number paired to the Private WhatsApp session.' })
      }
      if (next.publicBotNumber && publicBotNumber && next.publicBotNumber !== publicBotNumber) {
        return res.status(409).json({ ok: false, error: 'Public bot WhatsApp number must match the number already paired to the Public session.' })
      }
      ctx.ownerConfig = await saveOwnerConfig(OWNER_CONFIG_FILE, next)
      publishStudioEvent('owners.updated', {
        ownerConfigured: Boolean(ctx.ownerConfig.privateOwnerNumber && ctx.ownerConfig.publicOwnerNumber),
        privateOwnerConfigured: Boolean(ctx.ownerConfig.privateOwnerNumber),
        publicOwnerConfigured: Boolean(ctx.ownerConfig.publicOwnerNumber),
      })
      res.json({ ok: true, owners: ctx.ownerConfig })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not save owner settings.') })
    }
  })

  app.post('/api/accounts/:accountId/cancel-pairing', requireAdmin, async (req, res) => {
    try {
      const accountId = String(req.params.accountId || '').toLowerCase()
      if (!['private', 'public'].includes(accountId)) return res.status(404).json({ ok: false, error: 'Unknown WhatsApp account.' })
      const account = await ctx.accountRuntime.cancelPairing(accountId)
      res.json({ ok: true, account, accounts: ctx.accountRuntime.snapshot().accounts })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not cancel the replacement WhatsApp pairing attempt.') })
    }
  })
  app.post('/api/accounts/:accountId/pair-code', requireAdmin, async (req, res) => {
    try {
      const accountId = String(req.params.accountId || '').toLowerCase()
      if (!['private', 'public'].includes(accountId)) return res.status(404).json({ ok: false, error: 'Unknown WhatsApp account.' })
      const session = ctx.accountRuntime.get(accountId)
      const phoneNumber = accountId === 'private' ? ctx.ownerConfig.privateOwnerNumber : ctx.ownerConfig.publicBotNumber
      if (!phoneNumber) {
        return res.status(409).json({
          ok: false,
          error: accountId === 'private'
            ? 'Save the Private Owner number in Configuration before requesting a pairing code.'
            : 'Save the Public bot WhatsApp number in Public Configuration before requesting a pairing code.',
        })
      }
      const pairingCode = await ctx.accountRuntime.requestPairingCode(accountId, phoneNumber)
      res.json({ ok: true, accountId, pairingMode: 'code', pairingCode, phoneNumber, pairingExpiresAt: ctx.accountRuntime.snapshot().accounts[accountId].pairingExpiresAt })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Pairing code could not be generated. Check the server connection and retry shortly.') })
    }
  })
  app.get('/api/accounts/:accountId/qr', requireAdmin, async (req, res) => {
    try {
      const accountId = String(req.params.accountId || '').toLowerCase()
      if (!['private', 'public'].includes(accountId)) return res.status(404).json({ ok: false, error: 'Unknown WhatsApp account.' })
      const session = ctx.accountRuntime.snapshot().accounts[accountId]
      const challenge = ctx.accountRuntime.pairingChallenge(accountId)
      res.json({
        ok: true,
        accountId,
        qr: challenge.qr,
        pairingCode: challenge.pairingCode,
        pairingMode: challenge.mode || session.pairingMode || '',
        state: session.state,
        pairingInProgress: session.pairingInProgress,
        pairingSucceeded: session.pairingSucceeded,
        pairingExpiresAt: session.pairingExpiresAt,
        pairingError: session.pairingError,
      })
    } catch (error) {
      res.status(503).json({ ok: false, error: String(error?.message || 'Could not read the WhatsApp pairing QR.') })
    }
  })
  app.post('/api/accounts/:accountId/qr', requireAdmin, async (req, res) => {
    try {
      const accountId = String(req.params.accountId || '').toLowerCase()
      if (!['private', 'public'].includes(accountId)) return res.status(404).json({ ok: false, error: 'Unknown WhatsApp account.' })
      const result = await ctx.accountRuntime.startPairing(accountId)
      const challenge = ctx.accountRuntime.pairingChallenge(accountId)
      res.json({ ok: true, accountId, qr: challenge.qr, pairingMode: challenge.mode, state: result.state, pairingExpiresAt: result.pairingExpiresAt, pairingInProgress: result.pairingInProgress })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not request the WhatsApp pairing QR.') })
    }
  })
  app.post('/api/accounts/:accountId/reconnect', requireAdmin, async (req, res) => {
    try {
      const result = await ctx.accountRuntime.reconnect(req.params.accountId)
      res.json({ ok: true, account: result, accounts: ctx.accountRuntime.snapshot().accounts })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not reconnect this WhatsApp account.') })
    }
  })
  app.post('/api/accounts/:accountId/restart', requireAdmin, async (req, res) => {
    try {
      const result = await ctx.accountRuntime.restart(req.params.accountId)
      res.json({ ok: true, account: result, accounts: ctx.accountRuntime.snapshot().accounts })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not restart this WhatsApp account.') })
    }
  })
  app.post('/api/accounts/:accountId/stop', requireAdmin, async (req, res) => {
    try {
      const result = await ctx.accountRuntime.stop(req.params.accountId)
      res.json({ ok: true, account: result, accounts: ctx.accountRuntime.snapshot().accounts })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not stop this WhatsApp account.') })
    }
  })
  app.post('/api/accounts/:accountId/repair', requireAdmin, async (req, res) => {
    try {
      const result = await ctx.accountRuntime.repair(
        req.params.accountId,
        join(DATA_DIR, 'whatsapp-auth-backups'),
      )
      res.json({ ok: true, account: result, accounts: ctx.accountRuntime.snapshot().accounts })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not safely prepare this account for re-pairing.') })
    }
  })
  // Backwards-compatible pairing endpoint defaults to the existing public session.
  app.post('/api/pair-code', requireAdmin, async (req, res) => {
    try {
      const phoneNumber = normalizePhone(req.body?.phoneNumber)
      if (!phoneNumber) return res.status(400).json({ ok: false, error: 'Enter a valid international phone number using 7 to 15 digits.' })
      if (!ctx.ownerConfig.privateOwnerNumber || !ctx.ownerConfig.publicOwnerNumber || !ctx.ownerConfig.publicBotNumber) {
        return res.status(409).json({ ok: false, error: 'Save the Private Owner, Public Owner and Public bot numbers before pairing.' })
      }
      if (phoneNumber !== ctx.ownerConfig.publicBotNumber) {
        return res.status(409).json({ ok: false, error: 'The supplied number does not match the saved Public bot WhatsApp number. Update Configuration first.' })
      }
      const pairingCode = await ctx.accountRuntime.requestPairingCode('public', ctx.ownerConfig.publicBotNumber)
      res.json({ ok: true, accountId: 'public', pairingCode, pairingExpiresAt: ctx.accountRuntime.snapshot().accounts.public.pairingExpiresAt })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Pairing code could not be generated.') })
    }
  })
}
