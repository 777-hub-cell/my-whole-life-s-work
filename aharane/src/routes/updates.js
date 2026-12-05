import { MANUAL_EDIT_STATE_FILE, UPDATE_CHUNK_BYTES, UPDATE_STATE_FILE, UPLOADS_DIR } from '../config.js'
import { MAX_ARCHIVE_BYTES } from '../update-manager.js'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function registerUpdateRoutes(app, ctx) {
  const { assembleUpdateArchive, currentBotVersion, currentReleaseDirectory, currentUpdateState, prepareAndActivateUpdate, readJsonFile, requireAdmin, serializeSourceMutations, setDeployLockSource, uploadDirectory, validUpdateId, writeJsonAtomic } = ctx

  app.get('/api/update/status', requireAdmin, async (_req, res) => {
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    res.json({
      ok: true,
      currentVersion: await currentBotVersion(),
      update: await currentUpdateState(),
      manualEdits: {
        pending: manual?.status === 'pending',
        changedCount: manual?.modifiedPaths?.length || 0,
        stale: manual?.status === 'pending' && manual.currentRelease !== await currentReleaseDirectory(),
      },
      maxArchiveBytes: MAX_ARCHIVE_BYTES,
    })
  })

  app.post('/api/update/upload/start', requireAdmin, async (req, res) => {
    try {
      const updateId = String(req.body?.updateId || '')
      const filename = String(req.body?.filename || '')
      const size = Number(req.body?.size)
      const totalChunks = Number(req.body?.totalChunks)
      const sha256 = String(req.body?.sha256 || '').toLowerCase()
      if (!validUpdateId(updateId) || !/\.zip$/i.test(filename) || !Number.isSafeInteger(size) || size < 22 || size > MAX_ARCHIVE_BYTES) {
        return res.status(400).json({ ok: false, error: 'Choose a valid ZIP file no larger than 50 MB.' })
      }
      if (!Number.isInteger(totalChunks) || totalChunks !== Math.ceil(size / UPDATE_CHUNK_BYTES) || totalChunks > 50) {
        return res.status(400).json({ ok: false, error: 'The ZIP upload has an invalid chunk layout.' })
      }
      if (!/^[a-f0-9]{64}$/.test(sha256)) {
        return res.status(400).json({ ok: false, error: 'The ZIP upload is missing a valid SHA-256 checksum.' })
      }
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'An Aharane update is already running.' })
      const existingEntries = await readdir(UPLOADS_DIR, { withFileTypes: true })
      let retainedPackages = 0
      let retainedBytes = 0
      const now = Date.now()
      for (const entry of existingEntries) {
        if (!entry.isDirectory() || !validUpdateId(entry.name) || entry.name === updateId) continue
        const existingDirectory = uploadDirectory(entry.name)
        const existing = await readJsonFile(join(existingDirectory, 'upload.json'))
        if (!existing) continue
        const age = now - new Date(existing.createdAt || 0).getTime()
        if (existing.status === 'uploading' && age > 24 * 60 * 60 * 1000) {
          await rm(existingDirectory, { recursive: true, force: true })
          continue
        }
        if (['uploading', 'validated'].includes(existing.status)) {
          retainedPackages += 1
          retainedBytes += Number(existing.size) || 0
        }
      }
      if (retainedPackages >= 10 || retainedBytes + size > 250 * 1024 * 1024) {
        return res.status(507).json({ ok: false, error: 'The ZIP package library is full. Remove an older package before uploading another.' })
      }
      const directory = uploadDirectory(updateId)
      await rm(directory, { recursive: true, force: true })
      await mkdir(directory, { recursive: true, mode: 0o700 })
      await writeJsonAtomic(join(directory, 'upload.json'), {
        updateId, filename: filename.slice(0, 160), size, totalChunks, sha256, status: 'uploading',
        createdAt: new Date().toISOString(),
      })
      res.status(201).json({ ok: true, updateId, chunkBytes: UPDATE_CHUNK_BYTES, totalChunks })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || 'Could not start ZIP upload.') })
    }
  })

  app.post('/api/update/upload/chunk', requireAdmin, async (req, res) => {
    try {
      const updateId = String(req.body?.updateId || '')
      const index = Number(req.body?.index)
      const data = String(req.body?.data || '')
      const directory = uploadDirectory(updateId)
      const metadata = await readJsonFile(join(directory, 'upload.json'))
      if (!metadata || metadata.status !== 'uploading') return res.status(409).json({ ok: false, error: 'This ZIP upload is not active.' })
      if (!Number.isInteger(index) || index < 0 || index >= metadata.totalChunks || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
        return res.status(400).json({ ok: false, error: 'Invalid ZIP chunk.' })
      }
      const bytes = Buffer.from(data, 'base64')
      const expectedBytes = index === metadata.totalChunks - 1
        ? metadata.size - (index * UPDATE_CHUNK_BYTES)
        : UPDATE_CHUNK_BYTES
      if (bytes.toString('base64') !== data || bytes.length !== expectedBytes) {
        return res.status(400).json({ ok: false, error: 'The ZIP chunk failed its size check.' })
      }
      const partPath = join(directory, String(index).padStart(5, '0') + '.part')
      await writeFile(partPath, bytes, { flag: 'wx', mode: 0o600 })
      res.status(201).json({ ok: true, received: index + 1, total: metadata.totalChunks })
    } catch (error) {
      const status = /EEXIST/.test(String(error?.code || error?.message)) ? 409 : 400
      res.status(status).json({ ok: false, error: status === 409 ? 'This ZIP chunk was already received.' : String(error?.message || 'Could not store ZIP chunk.') })
    }
  })


  app.post('/api/update/upload/abort', requireAdmin, async (req, res) => {
    try {
      const updateId = String(req.body?.updateId || '')
      if (!validUpdateId(updateId)) {
        return res.status(400).json({ ok: false, error: 'Invalid ZIP upload ID.' })
      }
      if (ctx.updateInProgress) {
        return res.status(409).json({ ok: false, error: 'An update is being deployed; the upload cannot be aborted now.' })
      }
      const directory = uploadDirectory(updateId)
      const metadata = await readJsonFile(join(directory, 'upload.json'))
      if (!metadata) return res.status(404).json({ ok: false, error: 'The ZIP upload was not found.' })
      if (metadata.status === 'validated') {
        return res.status(409).json({ ok: false, error: 'This ZIP has already been validated. Remove it from Update packages instead.' })
      }
      if (metadata.status !== 'uploading') {
        return res.status(409).json({ ok: false, error: 'This ZIP upload cannot be aborted in its current state.' })
      }
      await rm(directory, { recursive: true, force: true })
      res.json({ ok: true, updateId, removed: true })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not abort the ZIP upload.') })
    }
  })

  app.post('/api/update/validate', requireAdmin, async (req, res) => {
    try {
      const updateId = String(req.body?.updateId || '')
      const { metadata, inspection, changes } = await assembleUpdateArchive(updateId)
      res.json({
        ok: true,
        updateId,
        filename: metadata.filename,
        manifest: inspection.manifest,
        fileCount: inspection.fileCount,
        totalUncompressedBytes: inspection.totalUncompressedBytes,
        files: inspection.files.slice(0, 250),
        changes,
        currentVersion: await currentBotVersion(),
      })
    } catch (error) {
      const failedUploadId = String(req.body?.updateId || '')
      if (validUpdateId(failedUploadId)) {
        await rm(uploadDirectory(failedUploadId), { recursive: true, force: true }).catch(() => {})
      }
      res.status(400).json({ ok: false, error: String(error?.message || 'ZIP validation failed.') })
    }
  })

  app.use('/api/update/deploy', serializeSourceMutations)
  app.post('/api/update/deploy', requireAdmin, async (req, res) => {
    const updateId = String(req.body?.updateId || '')
    if (!validUpdateId(updateId) || req.body?.confirm !== true) {
      return res.status(400).json({ ok: false, error: 'Explicit deployment confirmation is required.' })
    }
    if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'An Aharane update is already running.' })
    const manualEdits = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (manualEdits?.status === 'pending') return res.status(409).json({ ok: false, error: 'Apply or discard saved Files Manager edits before deploying a ZIP update.' })
    const metadata = await readJsonFile(join(uploadDirectory(updateId), 'upload.json'))
    if (!metadata || metadata.status !== 'validated' || !metadata.inspection) {
      return res.status(409).json({ ok: false, error: 'Validate this Aharane ZIP before deploying it.' })
    }
    if (!req.deployLockAcquired) return res.status(409).json({ ok: false, error: 'Could not acquire the Aharane deployment lock. Retry when no other operation is running.' })
    ctx.updateInProgress = true
    try {
      await setDeployLockSource('zip-update')
      await writeJsonAtomic(UPDATE_STATE_FILE, {
        status: 'preparing',
        updateId,
        version: metadata.inspection.manifest.bot_version,
        startedAt: new Date().toISOString(),
      })
    } catch (error) {
      ctx.updateInProgress = false
      return res.status(500).json({ ok: false, error: 'Could not record the ZIP deployment state.' })
    }
    req.keepDeployLock = true
    res.status(202).json({ ok: true, status: 'preparing', updateId, message: 'Aharane is preparing the new release. Keep this page open to follow its status.' })
    setImmediate(() => { void prepareAndActivateUpdate(updateId) })
  })
}
