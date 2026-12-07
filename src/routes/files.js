import { APP_BASE, CURRENT_RELEASE, DATA_DIR, MANUAL_EDIT_STATE_FILE, MAX_SOURCE_FILE_BYTES, RELEASES_DIR, SOURCE_EXTENSIONS, SOURCE_ROOT_FILES, UPDATE_DIR, UPDATE_STATE_FILE, UPLOADS_DIR, execFileAsync, isSourceAsset, logger } from '../config.js'
import { createSourceZip } from '../source-export.js'
import { createHash, randomUUID } from 'node:crypto'
import { constants as fsConstants, createReadStream } from 'node:fs'
import { mkdir, open, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, extname, join, sep } from 'node:path'

export function registerFileRoutes(app, ctx) {
  const { currentBotVersion, currentReleaseDirectory, currentUpdateState, ensureManualEditBackup, listSourceFiles, readJsonFile, recordManualEdit, recordManualEdits, recoverStaleManualEditWorkspace, requireAdmin, safeSourceTarget, serializeSourceMutations, setDeployLockSource, sourcePathError, sourceWorkspaceDirectory, uploadDirectory, validUpdateId, validateManualEditWorkspaceFiles, validateSourceContent, writeJsonAtomic } = ctx

  app.use('/api/files', serializeSourceMutations)

  app.get('/api/files/export', requireAdmin, async (_req, res) => {
    try {
      const files = []
      let totalBytes = 0
      async function walk(directory = '') {
        const listing = await listSourceFiles(directory)
        for (const child of listing.children) {
          const path = child.path
          if (child.type === 'folder') {
            await walk(path)
            continue
          }
          const target = await safeSourceTarget(path)
          if (!target.info?.isFile() || target.info.isSymbolicLink()) continue
          if (target.info.size > 8 * 1024 * 1024) {
            sourcePathError(413, 'EXPORT_FILE_TOO_LARGE', 'A source file is too large to include in the ZIP: ' + path)
          }
          const handle = await open(target.full, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0))
          try {
            const info = await handle.stat()
            if (!info.isFile() || info.size > 8 * 1024 * 1024) continue
            const content = await handle.readFile()
            totalBytes += content.length
            if (totalBytes > 45 * 1024 * 1024 || files.length >= 2000) {
              sourcePathError(413, 'EXPORT_TOO_LARGE', 'The source export exceeds the safe 45 MB or 2,000-file limit.')
            }
            files.push({ path, content })
          } finally {
            await handle.close().catch(() => {})
          }
        }
      }
      await walk('')
      if (!files.length) return res.status(404).json({ ok: false, error: 'No source files were found to export.' })
      const archive = createSourceZip(files)
      res.status(200)
        .set('Content-Type', 'application/zip')
        .set('Content-Disposition', 'attachment; filename="aharane-source.zip"')
        .set('Cache-Control', 'private, no-store, no-cache, must-revalidate')
        .set('Pragma', 'no-cache')
        .set('X-Content-Type-Options', 'nosniff')
        .set('Content-Length', String(archive.length))
        .send(archive)
    } catch (error) {
      res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'Could not export the Aharane source code.') })
    }
  })

  app.post('/api/files/export-selection', requireAdmin, async (req, res) => {
    try {
      const paths = Array.isArray(req.body?.paths) ? req.body.paths : []
      if (!paths.length || paths.length > 100) {
        return res.status(400).json({ ok: false, error: 'Select between 1 and 100 files or folders to export.' })
      }
      const files = [], seen = new Set()
      let totalBytes = 0
      async function addFile(path) {
        if (seen.has(path)) return
        const target = await safeSourceTarget(path)
        if (!target.info?.isFile() || target.info.isSymbolicLink()) return
        if (!SOURCE_EXTENSIONS.has(extname(path).toLowerCase()) && !isSourceAsset(path) && !SOURCE_ROOT_FILES.has(target.parts[0])) {
          sourcePathError(403, 'EXPORT_TYPE_BLOCKED', 'This file type is not available for export: ' + path)
        }
        if (target.info.size > 8 * 1024 * 1024) sourcePathError(413, 'EXPORT_FILE_TOO_LARGE', 'A selected file is too large: ' + path)
        const handle = await open(target.full, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0))
        try {
          const info = await handle.stat()
          if (!info.isFile() || info.size > 8 * 1024 * 1024) return
          const content = await handle.readFile()
          totalBytes += content.length
          if (totalBytes > 45 * 1024 * 1024 || files.length >= 2000) {
            sourcePathError(413, 'EXPORT_TOO_LARGE', 'The selected source exceeds the safe 45 MB or 2,000-file limit.')
          }
          seen.add(path);files.push({ path, content })
        } finally { await handle.close().catch(() => {}) }
      }
      async function walk(path) {
        const listing = await listSourceFiles(path)
        for (const child of listing.children) {
          if (child.type === 'folder') await walk(child.path)
          else await addFile(child.path)
        }
      }
      for (const raw of paths) {
        const path = String(raw || '')
        const target = await safeSourceTarget(path)
        if (target.info?.isDirectory()) await walk(path)
        else if (target.info?.isFile()) await addFile(path)
      }
      if (!files.length) return res.status(404).json({ ok: false, error: 'No eligible source files were found in that selection.' })
      const archive = createSourceZip(files)
      res.status(200)
        .set('Content-Type', 'application/zip')
        .set('Content-Disposition', 'attachment; filename="aharane-selection.zip"')
        .set('Cache-Control', 'private, no-store, no-cache, must-revalidate')
        .set('X-Content-Type-Options', 'nosniff')
        .set('Content-Length', String(archive.length))
        .send(archive)
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not export the selected source files.') })
    }
  })

  app.get('/api/files/tree', requireAdmin, async (req, res) => {
    try {
      const result = await listSourceFiles(String(req.query.item || ''))
      const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
      res.json({
        ok: true,
        ...result,
        pending: manual?.status === 'pending',
        changedCount: manual?.modifiedPaths?.length || 0,
        stale: manual?.status === 'pending' && manual.currentRelease !== await currentReleaseDirectory(),
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not list Aharane source files.') })
    }
  })

  app.get('/api/files/download', requireAdmin, async (req, res) => {
    try {
      const target = await safeSourceTarget(req.query.item)
      if (!target.info?.isFile()) return res.status(400).json({ ok: false, error: 'Choose a source file to download.' })
      const extension = extname(target.path).toLowerCase()
      const isUpdateArchive = extension === '.zip'
      if (!SOURCE_EXTENSIONS.has(extension) && !isSourceAsset(target.path) && !SOURCE_ROOT_FILES.has(target.parts[0]) && !isUpdateArchive) {
        return res.status(403).json({ ok: false, error: 'This file type is not available for download.' })
      }
      const MAX_DOWNLOAD_BYTES = isUpdateArchive ? 50 * 1024 * 1024 : 25 * 1024 * 1024
      if (target.info.size > MAX_DOWNLOAD_BYTES) {
        return res.status(413).json({
          ok: false,
          error: isUpdateArchive
            ? 'This ZIP exceeds the 50 MB update-package limit.'
            : 'This source file exceeds the 25 MB browser download limit.'
        })
      }
      const info = await stat(target.full)
      if (!info.isFile() || info.size > MAX_DOWNLOAD_BYTES) return res.status(413).json({ ok: false, error: 'The source file changed or exceeds the download limit.' })
      res.set('Content-Type', 'application/octet-stream')
      res.set('Content-Length', String(info.size))
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(target.parts.at(-1))}`)
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate')
      res.set('X-Content-Type-Options', 'nosniff')
      createReadStream(target.full).on('error', () => {
        if (!res.headersSent) res.status(500).json({ ok: false, error: 'Could not stream this source file.' })
        else res.destroy()
      }).pipe(res)
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not download this source file.') })
    }
  })

  app.get('/api/files/preview', requireAdmin, async (req, res) => {
    let handle
    try {
      const target = await safeSourceTarget(req.query.item)
      if (!target.info?.isFile()) return res.status(400).json({ ok: false, error: 'Choose a source file to preview.' })
      if (!SOURCE_EXTENSIONS.has(extname(target.path).toLowerCase()) && !SOURCE_ROOT_FILES.has(target.parts[0])) {
        return res.status(403).json({ ok: false, error: 'This file type is not available in the source editor.' })
      }
      if (target.info.size > MAX_SOURCE_FILE_BYTES) return res.status(413).json({ ok: false, error: 'This source file exceeds the 512 KB editor limit.' })
      handle = await open(target.full, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0))
      const info = await handle.stat()
      if (!info.isFile() || info.size > MAX_SOURCE_FILE_BYTES) return res.status(413).json({ ok: false, error: 'The file changed or exceeds the editor limit.' })
      const content = await handle.readFile('utf8')
      const sha256 = createHash('sha256').update(content).digest('hex')
      const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
      res.json({
        ok: true,
        path: target.path,
        name: target.parts.at(-1),
        content,
        size: info.size,
        modified: info.mtime.toISOString(),
        sha256,
        language: extname(target.path).slice(1) || 'text',
        pending: manual?.status === 'pending',
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read the selected source file.') })
    } finally {
      await handle?.close().catch(() => {})
    }
  })

  app.post('/api/files/diagnostics', requireAdmin, async (req, res) => {
    let temporary = ''
    try {
      const requestedPath = String(req.body?.path || '').trim()
      const target = await safeSourceTarget(requestedPath, { allowMissing: true })
      const extension = extname(target.path).toLowerCase()
      const content = String(req.body?.content ?? '')
      if (Buffer.byteLength(content, 'utf8') > MAX_SOURCE_FILE_BYTES) {
        return res.status(413).json({ ok: false, error: 'The editor buffer exceeds the 512 KB diagnostics limit.' })
      }
      if (extension === '.json') {
        try {
          JSON.parse(content)
          return res.json({ ok: true, supported: true, diagnostics: [] })
        } catch (error) {
          const message = String(error?.message || 'Invalid JSON')
          const position = Number(message.match(/position\s+(\d+)/i)?.[1] || 0)
          const before = content.slice(0, position)
          return res.json({
            ok: true,
            supported: true,
            diagnostics: [{
              severity: 'error',
              message: message.slice(0, 240),
              line: before.split('\n').length,
              column: before.length - before.lastIndexOf('\n'),
            }],
          })
        }
      }
      if (!['.js', '.mjs', '.cjs'].includes(extension)) {
        return res.json({
          ok: true,
          supported: false,
          reason: 'This file type does not have a syntax checker configured on the Aharane server.',
          diagnostics: [],
        })
      }
      const checkExtension = extension === '.cjs' ? '.cjs' : '.mjs'
      temporary = join(UPDATE_DIR, 'editor-diagnostic-' + randomUUID() + checkExtension)
      await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      try {
        await execFileAsync(process.execPath, ['--check', temporary], {
          cwd: await currentReleaseDirectory(),
          timeout: 10_000,
          maxBuffer: 64 * 1024,
        })
        return res.json({ ok: true, supported: true, diagnostics: [] })
      } catch (error) {
        const output = String(error?.stderr || error?.stdout || error?.message || 'JavaScript syntax check failed.')
        const location = output.match(/editor-diagnostic-[^:\s]+:(\d+)(?::(\d+))?/)
        const errorLine = output.split('\n').find(line => /SyntaxError:|Error:/.test(line))
        return res.json({
          ok: true,
          supported: true,
          diagnostics: [{
            severity: 'error',
            message: String(errorLine || output).replaceAll(temporary, target.path).trim().slice(0, 300),
            line: location ? Number(location[1]) : null,
            column: location?.[2] ? Number(location[2]) : null,
          }],
        })
      }
    } catch (error) {
      res.status(error?.status || 400).json({
        ok: false,
        error: String(error?.message || 'Could not run source diagnostics.'),
      })
    } finally {
      if (temporary) await rm(temporary, { force: true }).catch(() => {})
    }
  })

  app.get('/api/files/draft-status', requireAdmin, async (_req, res) => {
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    res.json({
      ok: true,
      pending: manual?.status === 'pending',
      modifiedPaths: manual?.status === 'pending' ? (manual.modifiedPaths || []) : [],
      changedCount: manual?.status === 'pending' ? (manual.modifiedPaths || []).length : 0,
    })
  })

  app.post('/api/files', requireAdmin, async (req, res) => {
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Aharane is currently deploying. File changes are disabled.' })
      const parentPath = String(req.body?.parentPath || '')
      const name = String(req.body?.name || '').trim()
      const type = String(req.body?.type || 'file')
      const initialParent = await safeSourceTarget(parentPath)
      if (!initialParent.info?.isDirectory()) return res.status(400).json({ ok: false, error: 'Choose an existing source folder.' })
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name) || name.startsWith('.')) {
        return res.status(400).json({ ok: false, error: 'Use a simple file or folder name without hidden path segments.' })
      }
      const childPath = initialParent.path + '/' + name
      const initialTarget = await safeSourceTarget(childPath, { allowMissing: true })
      if (initialTarget.info) return res.status(409).json({ ok: false, error: 'A file or folder with that name already exists.' })
      if (type === 'folder' && req.body?.content !== undefined) {
        return res.status(400).json({ ok: false, error: 'Folders cannot contain file content.' })
      }
      if (type !== 'folder' && (type !== 'file' || !SOURCE_EXTENSIONS.has(extname(name).toLowerCase()))) {
        return res.status(400).json({ ok: false, error: 'Choose a supported source-file extension such as .js, .json, .md, .html or .css.' })
      }

      await ensureManualEditBackup()
      const parent = await safeSourceTarget(parentPath)
      if (!parent.info?.isDirectory()) return res.status(400).json({ ok: false, error: 'The source folder changed. Refresh the Files Manager.' })
      const target = await safeSourceTarget(parent.path + '/' + name, { allowMissing: true })
      if (target.info) return res.status(409).json({ ok: false, error: 'A file or folder with that name already exists.' })

      if (type === 'folder') {
        await mkdir(target.full, { mode: 0o750 })
        try { await recordManualEdit(target.path, 'created-folder') }
        catch (error) { await rm(target.full, { recursive: true, force: true }).catch(() => {}); throw error }
        return res.status(201).json({ ok: true, path: target.path, type: 'folder' })
      }

      const content = String(req.body?.content ?? '')
      await validateSourceContent(target.path, content)
      await writeFile(target.full, content, { encoding: 'utf8', mode: 0o640, flag: 'wx' })
      try {
        const savedContent = await readFile(target.full, 'utf8')
        if (savedContent !== content) throw new Error('The new file did not pass its on-disk save check. Refresh Files and try again.')
        await recordManualEdit(target.path, 'created-file')
      } catch (error) {
        await rm(target.full, { force: true }).catch(() => {})
        throw error
      }
      res.status(201).json({ ok: true, path: target.path, type: 'file', size: Buffer.byteLength(content) })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not create the source file or folder.') })
    }
  })

  app.put('/api/files/content', requireAdmin, async (req, res) => {
    let handle, manual
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Aharane is currently deploying. File changes are disabled.' })
      let target = await safeSourceTarget(req.body?.path)
      if(isSourceAsset(target.path))return res.status(400).json({ok:false,error:'Binary assets can be downloaded or replaced through a ZIP update, not edited as text.'})
      if (!target.info?.isFile()) return res.status(400).json({ ok: false, error: 'Choose an existing source file.' })
      const content = String(req.body?.content ?? '')
      // Autosave must preserve temporarily incomplete JS/JSON drafts while the user types.
      // Full syntax checks run when staged changes are applied.
      await validateSourceContent(target.path, content, { syntax: false })
      handle = await open(target.full, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0))
      const original = await handle.readFile()
      const currentHash = createHash('sha256').update(original).digest('hex')
      await handle.close()
      handle = null
      const expectedSha256 = String(req.body?.expectedSha256 || '')
      if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
        return res.status(400).json({ ok: false, error: 'The editor is missing its file-version check. Reload the file before saving.' })
      }
      if (expectedSha256 !== currentHash) {
        return res.status(409).json({ ok: false, error: 'This file changed after you opened it. Reload it before saving to avoid overwriting newer content.' })
      }

      await ensureManualEditBackup()
      target = await safeSourceTarget(target.path)
      if (!target.info?.isFile()) return res.status(409).json({ ok: false, error: 'The source file changed. Reload the Files Manager.' })
      const temporary = target.full + '.aharane-edit-' + randomUUID()
      const originalBytes = Buffer.from(original)
      let replaced = false
      try {
        await writeFile(temporary, content, { encoding: 'utf8', mode: 0o640, flag: 'wx' })
        const stagedContent = await readFile(temporary, 'utf8')
        if (stagedContent !== content) throw new Error('The temporary file failed verification. The existing file was not changed.')
        await rename(temporary, target.full)
        replaced = true
        const savedContent = await readFile(target.full, 'utf8')
        if (savedContent !== content) {
          const restore = target.full + '.aharane-restore-' + randomUUID()
          await writeFile(restore, originalBytes, { mode: 0o640, flag: 'wx' })
          await rename(restore, target.full)
          replaced = false
          throw new Error('The saved file failed verification. The previous content was restored.')
        }
        manual = await recordManualEdit(target.path, 'modified-file')
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {})
        if (replaced) {
          const restore = target.full + '.aharane-restore-' + randomUUID()
          await writeFile(restore, originalBytes, { mode: 0o640, flag: 'wx' }).then(() => rename(restore, target.full)).catch(() => {})
          await rm(restore, { force: true }).catch(() => {})
        }
        throw error
      }
      res.json({
        ok: true,
        path: target.path,
        size: Buffer.byteLength(content),
        sha256: createHash('sha256').update(content).digest('hex'),
        pending: true,
        changedCount: manual.modifiedPaths.length,
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not save the source file.') })
    } finally {
      await handle?.close().catch(() => {})
    }
  })


  app.post('/api/files/rename', requireAdmin, async (req, res) => {
    let renamed = null
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Aharane is currently deploying. File changes are disabled.' })
      const sourcePath = String(req.body?.path || '')
      const name = String(req.body?.name || '').trim()
      const source = await safeSourceTarget(sourcePath)
      if (source.parts.length < 2) return res.status(403).json({ ok: false, error: 'Root project folders and protected root files cannot be renamed.' })
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name) || name.startsWith('.')) return res.status(400).json({ ok: false, error: 'Use a simple file or folder name.' })
      const parentPath = source.parts.slice(0, -1).join('/')
      const parent = await safeSourceTarget(parentPath)
      const destinationPath = parent.path + '/' + name
      if (destinationPath === source.path) return res.json({ ok: true, path: source.path, pending: false })
      const existing = await safeSourceTarget(destinationPath, { allowMissing: true })
      if (existing.info) return res.status(409).json({ ok: false, error: 'A file or folder with that name already exists.' })
      await ensureManualEditBackup()
      const currentSource = await safeSourceTarget(source.path)
      const currentDestination = await safeSourceTarget(destinationPath, { allowMissing: true })
      await rename(currentSource.full, currentDestination.full)
      renamed = { source: currentSource.full, destination: currentDestination.full }
      await recordManualEdits([
        { path: currentSource.path, action: 'renamed-from' },
        { path: destinationPath, action: 'renamed-to' },
      ])
      res.json({ ok: true, path: destinationPath, pending: true })
    } catch (error) {
      if (renamed) await rename(renamed.destination, renamed.source).catch(() => {})
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not rename the selected source item.') })
    }
  })
  app.post('/api/files/move', requireAdmin, async (req, res) => {
    const moved = []
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Aharane is currently deploying. File changes are disabled.' })
      const rawPaths = Array.isArray(req.body?.paths) ? req.body.paths : [req.body?.path]
      const paths = [...new Set(rawPaths.map(value => String(value || '')).filter(Boolean))]
      if (!paths.length || paths.length > 50) return res.status(400).json({ ok: false, error: 'Choose between 1 and 50 source items to move.' })
      const initialSources = []
      for (const sourcePath of paths) {
        const source = await safeSourceTarget(sourcePath)
        if (source.parts.length < 2) return res.status(403).json({ ok: false, error: 'Root project folders and protected root files cannot be moved.' })
        initialSources.push(source)
      }
      for (let i = 0; i < initialSources.length; i += 1) {
        for (let j = i + 1; j < initialSources.length; j += 1) {
          const a = initialSources[i].path, b = initialSources[j].path
          if (a.startsWith(b + '/') || b.startsWith(a + '/')) {
            return res.status(400).json({ ok: false, error: 'Do not select both a folder and one of its contents.' })
          }
        }
      }
      const destinationValue = String(req.body?.destination || '').trim()
      const initialRoot = destinationValue ? null : await sourceWorkspaceDirectory()
      const initialParent = destinationValue
        ? await safeSourceTarget(destinationValue)
        : { path: '', full: initialRoot, info: await stat(initialRoot) }
      if (!initialParent.info?.isDirectory()) return res.status(400).json({ ok: false, error: 'Choose an existing destination folder.' })
      const plans = [], plannedDestinations = new Set()
      for (const source of initialSources) {
        if (initialParent.full === source.full || initialParent.full.startsWith(source.full + sep)) {
          return res.status(400).json({ ok: false, error: 'A folder cannot be moved inside itself.' })
        }
        const destinationPath = initialParent.path ? initialParent.path + '/' + source.parts.at(-1) : source.parts.at(-1)
        if (destinationPath === source.path) return res.status(400).json({ ok: false, error: 'The item is already in that folder.' })
        if (plannedDestinations.has(destinationPath)) {
          return res.status(409).json({ ok: false, error: 'Two selected items have the same name. Move them separately or rename one first.' })
        }
        plannedDestinations.add(destinationPath)
        const target = await safeSourceTarget(destinationPath, { allowMissing: true })
        if (target.info) return res.status(409).json({ ok: false, error: 'The destination already contains an item named ' + source.parts.at(-1) + '.' })
        plans.push({ sourcePath: source.path, destinationPath })
      }
      await ensureManualEditBackup()
      const finalRoot = destinationValue ? null : await sourceWorkspaceDirectory()
      const finalParent = destinationValue
        ? await safeSourceTarget(destinationValue)
        : { path: '', full: finalRoot, info: await stat(finalRoot) }
      if (!finalParent.info?.isDirectory()) return res.status(409).json({ ok: false, error: 'The destination folder changed. Refresh the Files Manager.' })
      const finalPlans = []
      for (const plan of plans) {
        const source = await safeSourceTarget(plan.sourcePath)
        const destination = await safeSourceTarget(plan.destinationPath, { allowMissing: true })
        if (!source.info || destination.info || finalParent.full === source.full || finalParent.full.startsWith(source.full + sep)) {
          return res.status(409).json({ ok: false, error: 'A selected item or its destination changed. Refresh the Files Manager.' })
        }
        finalPlans.push({ source, destination })
      }
      for (const plan of finalPlans) {
        await rename(plan.source.full, plan.destination.full)
        moved.push(plan)
      }
      const journal = []
      for (const { source, destination } of moved) {
        journal.push(
          { path: source.path, action: 'moved-from' },
          { path: destination.path, action: 'moved-to' },
        )
      }
      await recordManualEdits(journal)
      res.json({ ok: true, moved: moved.map(item => ({ from: item.source.path, to: item.destination.path })), pending: true })
    } catch (error) {
      for (const item of [...moved].reverse()) {
        await rename(item.destination.full, item.source.full).catch(() => {})
      }
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not move the selected source items.') })
    }
  })

  app.post('/api/files/delete', requireAdmin, async (req, res) => {
    const deleted = []
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Aharane is currently deploying. File changes are disabled.' })
      const paths = Array.isArray(req.body?.paths) ? [...new Set(req.body.paths.map(String))] : []
      if (!paths.length || paths.length > 50) return res.status(400).json({ ok: false, error: 'Choose between 1 and 50 source items.' })
      const initialTargets = []
      for (const sourcePath of paths) {
        const target = await safeSourceTarget(sourcePath)
        if (!target.info?.isFile() && !target.info?.isDirectory()) {
          return res.status(400).json({ ok: false, error: 'Choose an existing source file or folder.' })
        }
        if (target.parts.length === 1 && (target.info.isDirectory() || SOURCE_ROOT_FILES.has(target.parts[0]))) {
          return res.status(403).json({ ok: false, error: 'Root project folders and protected root files cannot be deleted.' })
        }
        initialTargets.push({ path: target.path, isDirectory: target.info.isDirectory() })
      }
      const selectedPaths = initialTargets.map(item => item.path)
      for (let i = 0; i < selectedPaths.length; i += 1) {
        for (let j = i + 1; j < selectedPaths.length; j += 1) {
          if (selectedPaths[i].startsWith(selectedPaths[j] + '/') || selectedPaths[j].startsWith(selectedPaths[i] + '/')) {
            return res.status(400).json({ ok: false, error: 'Do not select both a folder and one of its contents.' })
          }
        }
      }
      await ensureManualEditBackup()
      const targets = []
      for (const item of initialTargets) {
        const target = await safeSourceTarget(item.path)
        if ((!target.info?.isFile() && !target.info?.isDirectory()) || target.info.isDirectory() !== item.isDirectory) {
          return res.status(409).json({ ok: false, error: 'A selected source item changed. Refresh the Files Manager.' })
        }
        targets.push(target)
      }
      const stagedTombstones = []
      try {
        for (const target of targets) {
          const tombstone = join(dirname(target.full), '.aharane-delete-' + randomUUID())
          await rename(target.full, tombstone)
          stagedTombstones.push({ target, tombstone })
        }
        await recordManualEdits(stagedTombstones.map(({ target }) => ({
          path: target.path,
          action: target.info.isDirectory() ? 'deleted-folder' : 'deleted-file',
        })))
      } catch (error) {
        for (const item of [...stagedTombstones].reverse()) {
          await rename(item.tombstone, item.target.full).catch(rollbackError => {
            logger.error({ event: 'files.delete-rollback-failed', path: item.target.path, error: String(rollbackError?.message || rollbackError) })
          })
        }
        throw error
      }
      const cleanupPending = []
      for (const item of stagedTombstones) {
        try { await rm(item.tombstone, { recursive: item.target.info.isDirectory(), force: true }) }
        catch (error) {
          cleanupPending.push(item.target.path)
          logger.warn({ event: 'files.delete-tombstone-cleanup-pending', path: item.target.path, error: String(error?.message || error) })
        }
        deleted.push(item.target)
      }
      res.json({ ok: true, deleted: deleted.map(target => target.path), cleanupPending, pending: true })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not delete the selected source items.') })
    }
  })

  app.post('/api/files/apply', requireAdmin, async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Explicit confirmation is required to apply saved file edits.' })
    if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Another Aharane deployment is already running.' })
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (!manual || manual.status !== 'pending' || !Array.isArray(manual.modifiedPaths) || !manual.modifiedPaths.length) {
      return res.status(409).json({ ok: false, error: 'There are no saved manual file edits to apply.' })
    }
    if (!req.deployLockAcquired) return res.status(409).json({ ok: false, error: 'Could not acquire the Aharane deployment lock. Retry when no other operation is running.' })
    ctx.updateInProgress = true
    try {
      await setDeployLockSource('manual-files')
      const current = await currentReleaseDirectory()
      const workspace = String(manual.workspaceRelease || '')
      if (current !== manual.currentRelease || !workspace.startsWith(RELEASES_DIR + sep)) {
        ctx.updateInProgress = false
        return res.status(409).json({ ok: false, error: 'The active release or edit workspace changed. Recover the Files Manager draft before applying these edits.' })
      }
      const actualWorkspace = await realpath(workspace)
      if (!actualWorkspace.startsWith(RELEASES_DIR + sep) || actualWorkspace === current) {
        ctx.updateInProgress = false
        return res.status(409).json({ ok: false, error: 'The saved edit workspace is not a separate Aharane release.' })
      }
      await validateManualEditWorkspaceFiles(actualWorkspace, manual.modifiedPaths)
      await execFileAsync(process.execPath, ['--check', join(actualWorkspace, 'src/index.js')], { cwd: actualWorkspace, timeout: 15_000, maxBuffer: 1024 * 1024 })
      await execFileAsync('npm', ['run', 'check'], {
        cwd: actualWorkspace,
        timeout: 2 * 60 * 1000,
        maxBuffer: 8 * 1024 * 1024,
        env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: DATA_DIR, NODE_ENV: 'test', NPM_CONFIG_CACHE: join(UPDATE_DIR, 'npm-cache'), NPM_CONFIG_IGNORE_SCRIPTS: 'true', NPM_CONFIG_FUND: 'false', NPM_CONFIG_AUDIT: 'false' },
      })
      const updateId = randomUUID()
      await writeJsonAtomic(UPDATE_STATE_FILE, {
        status: 'awaiting-healthcheck',
        source: 'manual-files',
        updateId,
        version: await currentBotVersion(),
        changedCount: manual.modifiedPaths.length,
        changedFiles: manual.modifiedPaths.slice(0, 100).map(item => String(item?.path || '').slice(0, 200)),
        previousRelease: current,
        candidateRelease: actualWorkspace,
        startedAt: new Date().toISOString(),
      })
      const nextLink = join(APP_BASE, '.current-manual-' + randomUUID())
      try {
        await symlink(actualWorkspace, nextLink, 'dir')
        await rename(nextLink, CURRENT_RELEASE)
      } catch (error) {
        await rm(nextLink, { force: true }).catch(() => {})
        ctx.updateInProgress = false
        await writeJsonAtomic(UPDATE_STATE_FILE, {
          status: 'failed',
          source: 'manual-files',
          updateId,
          message: String(error?.message || 'Could not activate the saved source release.').slice(0, 300),
          finishedAt: new Date().toISOString(),
        }).catch(() => {})
        throw error
      }
      req.keepDeployLock = true
      res.status(202).json({ ok: true, status: 'awaiting-healthcheck', updateId, message: 'Saved file changes passed validation. Aharane is switching to the prepared release and restarting.' })
      setTimeout(() => process.exit(1), 350)
    } catch (error) {
      ctx.updateInProgress = false
      res.status(error?.status || 400).json({ ok: false, error: String(error?.stderr || error?.message || 'Source validation failed.').slice(0, 1200) })
    }
  })

  app.post('/api/files/discard', requireAdmin, async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Explicit confirmation is required to discard saved file edits.' })
    if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Another Aharane deployment is already running.' })
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (!manual || manual.status !== 'pending') return res.status(409).json({ ok: false, error: 'There are no saved manual edits to discard.' })
    try {
      const current = await currentReleaseDirectory()
      const workspace = String(manual.workspaceRelease || '')
      if (!workspace.startsWith(RELEASES_DIR + sep)) {
        return res.status(409).json({ ok: false, error: 'The saved edit workspace is outside Aharane releases.' })
      }
      const actualWorkspace = await realpath(workspace)
      if (!actualWorkspace.startsWith(RELEASES_DIR + sep) || actualWorkspace === current) {
        return res.status(409).json({ ok: false, error: 'The saved edit workspace is not a separate Aharane release.' })
      }
      await rm(actualWorkspace, { recursive: true, force: true })
      await rm(MANUAL_EDIT_STATE_FILE, { force: true })
      res.json({ ok: true, pending: false, message: 'The staged edits were discarded. The running Aharane release was never changed.' })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not discard saved file edits.') })
    }
  })

  app.post('/api/files/recover', requireAdmin, async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Explicit confirmation is required to recover the saved draft.' })
    if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Another Aharane deployment is already running.' })
    try {
      const recovered = await recoverStaleManualEditWorkspace()
      res.json({
        ok: true,
        pending: true,
        stale: false,
        recovered: Boolean(recovered.recovered),
        changedCount: recovered.modifiedPaths?.length || 0,
        message: recovered.recovered
          ? 'The staged draft was recovered onto the current Aharane release. The running bot was not changed.'
          : 'The staged draft already belongs to the current Aharane release.',
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not recover the saved Files Manager draft.') })
    }
  })

  app.get('/api/files/packages', requireAdmin, async (_req, res) => {
    try {
      const entries = await readdir(UPLOADS_DIR, { withFileTypes: true })
      const packages = []
      for (const entry of entries) {
        if (!entry.isDirectory() || !validUpdateId(entry.name)) continue
        const directory = uploadDirectory(entry.name)
        const metadata = await readJsonFile(join(directory, 'upload.json'))
        if (!metadata || metadata.status !== 'validated' || !metadata.inspection) continue
        const archive = await stat(join(directory, 'update.zip')).catch(() => null)
        if (!archive?.isFile()) continue
        packages.push({
          updateId: entry.name,
          filename: metadata.filename,
          size: metadata.size,
          status: metadata.status,
          version: metadata.inspection.manifest.bot_version,
          createdAt: metadata.createdAt,
          validatedAt: metadata.validatedAt || null,
          fileCount: metadata.inspection.fileCount,
        })
      }
      packages.sort((a, b) => String(b.validatedAt || b.createdAt).localeCompare(String(a.validatedAt || a.createdAt)))
      res.json({ ok: true, packages })
    } catch {
      res.status(500).json({ ok: false, error: 'Could not read Aharane update packages.' })
    }
  })

  app.post('/api/files/packages/remove', requireAdmin, async (req, res) => {
    try {
      const updateId = String(req.body?.updateId || '')
      if (!validUpdateId(updateId)) return res.status(400).json({ ok: false, error: 'Invalid package ID.' })
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'A deployment is running; packages cannot be removed right now.' })
      const directory = uploadDirectory(updateId)
      const metadata = await readJsonFile(join(directory, 'upload.json'))
      if (!metadata || metadata.status !== 'validated') return res.status(404).json({ ok: false, error: 'The update package was not found.' })
      const current = await currentUpdateState()
      if (current.updateId === updateId && ['preparing', 'awaiting-healthcheck'].includes(current.status)) {
        return res.status(409).json({ ok: false, error: 'This package is currently being deployed.' })
      }
      await rm(directory, { recursive: true, force: true })
      res.json({ ok: true })
    } catch {
      res.status(400).json({ ok: false, error: 'Could not remove the selected ZIP package.' })
    }
  })
}
