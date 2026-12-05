import { isValidEnvKey, saveEnvOverrides, setEnvOverride } from '../../lib/env/env-overrides.js'
import { logger } from '../config.js'
import { normalizeChatAppearance, normalizeStudioSettings, saveStudioSettings } from '../studio-settings.js'
import express from 'express'
import { readFile, rm, writeFile } from 'node:fs/promises'

export function registerSettingsRoutes(app, ctx) {
  const { CHAT_WALLPAPER_FILE, SETTINGS_FILE, aiReplyService, currentEnvironmentRows, publishStudioEvent, requireAdmin } = ctx

  app.get('/api/env', requireAdmin, async (_req, res) => {
    try {
      res.json({ ok: true, env: await currentEnvironmentRows(), owners: {
        privateOwnerNumber: ctx.ownerConfig.privateOwnerNumber,
        publicOwnerNumber: ctx.ownerConfig.publicOwnerNumber,
        allowedPublicSenders: ctx.ownerConfig.allowedPublicSenders,
      } })
    } catch (error) {
      logger.warn({ event: 'environment.discovery-failed', error: String(error?.message || error).slice(0, 180) })
      res.status(500).json({ ok: false, error: 'Could not inspect the current server environment.' })
    }
  })
  app.put('/api/env', requireAdmin, async (req, res) => {
    try {
      const rows = Array.isArray(req.body?.env) ? req.body.env : []
      const next = structuredClone(ctx.studioSettings)
      const MASKED = new Set(['Configured', 'Not configured', 'Configured · value hidden'])
      const derived = new Set(['AI_REPLY_PROVIDER', 'AI_REPLY_MODEL', 'AI_REPLY_STATUS'])
      let envTouched = false
      for (const row of rows) {
        const key = String(row?.key || '')
        const match = key.match(/^(PRIVATE|PUBLIC)_(BOT_NAME|COMMAND_PREFIX|AUTO_READ|SHOW_TYPING|REJECT_CALLS|ALWAYS_ONLINE|COMMAND_COOLDOWN|WELCOME_MESSAGE)$/)
        if (!match) {
          // Any other variable is a real process.env entry. The client sends every
          // row, so only a value that differs from the current one is an edit.
          if (!isValidEnvKey(key) || derived.has(key) || row?.readOnly === true) continue
          if (row.reset === true) { setEnvOverride(key, undefined); envTouched = true; continue }
          if (typeof row.value !== 'string' || MASKED.has(row.value)) continue
          if (row.value === String(process.env[key] ?? '')) continue
          setEnvOverride(key, row.value); envTouched = true
          continue
        }
        const scope = match[1].toLowerCase()
        const setting = {
          BOT_NAME: 'botName', COMMAND_PREFIX: 'prefix', AUTO_READ: 'autoRead', SHOW_TYPING: 'showTyping',
          REJECT_CALLS: 'rejectCalls', ALWAYS_ONLINE: 'alwaysOnline',
          COMMAND_COOLDOWN: 'commandCooldown', WELCOME_MESSAGE: 'welcomeMessage',
        }[match[2]]
        let value = row.value
        if (['autoRead','showTyping','rejectCalls','alwaysOnline'].includes(setting)) value = String(value).toLowerCase() === 'true'
        if (setting === 'commandCooldown') value = Number(value)
        next[scope][setting] = value
      }
      if (envTouched) saveEnvOverrides()
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      for (const accountId of ['private', 'public']) {
        const socket = ctx.accountRuntime.get(accountId).socket
        if (socket?.sendPresenceUpdate) await socket.sendPresenceUpdate(ctx.studioSettings[accountId].alwaysOnline ? 'available' : 'unavailable').catch(() => {})
      }
      publishStudioEvent('settings.updated', { private: true, public: true })
      res.json({ ok: true, env: await currentEnvironmentRows(), settings: ctx.studioSettings })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not save the managed environment settings.') })
    }
  })
  app.get('/api/ai/availability', requireAdmin, (_req, res) => {
    // Capability metadata only. Never return the configured API key.
    res.json({ ok: true, ...aiReplyService.availability() })
  })
  app.post('/api/ai/reply', requireAdmin, async (req, res) => {
    try {
      if (!aiReplyService.availability().enabled) {
        return res.status(409).json({ ok: false, error: 'AI Reply is unavailable because no Groq AI key is configured in Aharane’s ENV.' })
      }
      const reply = await aiReplyService.generate({
        message: req.body?.message,
        quotedMessage: req.body?.quotedMessage,
        tone: req.body?.tone,
        instruction: req.body?.instruction,
      })
      res.json({
        ok: true,
        reply,
        provider: aiReplyService.availability().provider,
        model: aiReplyService.availability().model,
      })
    } catch (error) {
      res.status(error?.status || 503).json({
        ok: false,
        error: String(error?.message || 'The AI reply could not be generated. Try again shortly.').slice(0, 260),
      })
    }
  })
  app.get('/api/settings', requireAdmin, (_req, res) => res.json({ ok: true, settings: ctx.studioSettings }))
  app.get('/api/chat-appearance', requireAdmin, (_req, res) => res.json({ ok: true, appearance: ctx.studioSettings.chatAppearance }))
  app.put('/api/chat-appearance', requireAdmin, async (req, res) => {
    try {
      const next = structuredClone(ctx.studioSettings)
      next.chatAppearance = normalizeChatAppearance(req.body?.appearance || {})
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      publishStudioEvent('chat.appearance.updated', {})
      res.json({ ok: true, appearance: ctx.studioSettings.chatAppearance })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not save chat appearance.') })
    }
  })
  app.get('/api/chat-appearance/wallpaper', requireAdmin, async (_req, res) => {
    try {
      const buffer = await readFile(CHAT_WALLPAPER_FILE)
      res.set('Content-Type', ctx.studioSettings.chatAppearance.customWallpaperMime || 'image/png')
      res.set('Cache-Control', 'private, max-age=3600')
      res.send(buffer)
    } catch {
      res.status(404).json({ ok: false, error: 'No custom chat wallpaper is saved.' })
    }
  })
  app.post('/api/chat-appearance/wallpaper', requireAdmin, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb' }), async (req, res) => {
    try {
      const mime = String(req.get('content-type') || '').split(';')[0].toLowerCase()
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length || req.body.length > 2 * 1024 * 1024) {
        return res.status(400).json({ ok: false, error: 'Choose a JPG, PNG or WebP image up to 2 MB.' })
      }
      await writeFile(CHAT_WALLPAPER_FILE, req.body, { mode: 0o600 })
      const next = structuredClone(ctx.studioSettings)
      next.chatAppearance = normalizeChatAppearance({ ...next.chatAppearance, wallpaper: 'custom', customWallpaperMime: mime })
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      res.json({ ok: true, appearance: ctx.studioSettings.chatAppearance })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not save the wallpaper.') })
    }
  })
  app.delete('/api/chat-appearance/wallpaper', requireAdmin, async (_req, res) => {
    try {
      await rm(CHAT_WALLPAPER_FILE, { force: true })
      const next = structuredClone(ctx.studioSettings)
      next.chatAppearance = normalizeChatAppearance({ ...next.chatAppearance, wallpaper: 'default', customWallpaperMime: '' })
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      res.json({ ok: true, appearance: ctx.studioSettings.chatAppearance })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not remove the wallpaper.') })
    }
  })
  app.put('/api/settings', requireAdmin, async (req, res) => {
    try {
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(req.body?.settings || {}))
      for (const accountId of ['private', 'public']) {
        const socket = ctx.accountRuntime.get(accountId).socket
        if (socket?.sendPresenceUpdate) await socket.sendPresenceUpdate(ctx.studioSettings[accountId].alwaysOnline ? 'available' : 'unavailable').catch(() => {})
      }
      publishStudioEvent('settings.updated', { private: true, public: true })
      res.json({ ok: true, settings: ctx.studioSettings })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not save settings.') })
    }
  })
}
