import { APP_BASE, CURRENT_RELEASE, DATA_DIR, DEPLOY_LOCK_DIR, MANUAL_EDIT_STATE_FILE, MAX_SOURCE_FILE_BYTES, RELEASES_DIR, SOURCE_DIRS, SOURCE_EXTENSIONS, SOURCE_ROOT_FILES, UPDATE_DIR, UPDATE_STATE_FILE, UPLOADS_DIR, execFileAsync, isSourceAsset, logger } from './config.js'
import { compareUpdateContents, extractUpdateArchive, inspectUpdateArchive, summarizeUpdateChanges, normalizeUpdatePath } from './update-manager.js'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createDeploymentHistoryStore } from './deployment-history.js'
import { appendFile, cp, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'

// Source workspace, manual edits and ZIP update/deploy workflow.
export function createUpdateService(ctx) {
  const deploymentHistory = createDeploymentHistoryStore({ dataDir: DATA_DIR, maxEntries: 250 })
  async function readJsonFile(filePath) {
    try { return JSON.parse(await readFile(filePath, 'utf8')) }
    catch { return null }
  }

  async function writeJsonAtomic(filePath, value) {
    if (filePath === UPDATE_STATE_FILE) {
      const previousState = await readJsonFile(UPDATE_STATE_FILE)
      if (previousState?.updateId && previousState?.source && previousState?.status) {
        await deploymentHistory.upsert(previousState).catch(error => {
          logger.warn({ event: 'deployment-history.sync-before-state-write-failed', error: String(error?.message || error).slice(0, 180) })
        })
      }
    }
    await mkdir(dirname(filePath), { recursive: true, mode: 0o700 })
    const temporary = filePath + '.tmp-' + randomUUID()
    await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' })
    await rename(temporary, filePath)
    if (filePath === UPDATE_STATE_FILE && value?.updateId && value?.source && value?.status) {
      await deploymentHistory.upsert(value).catch(error => {
        logger.warn({ event: 'deployment-history.state-write-failed', error: String(error?.message || error).slice(0, 180) })
      })
    }
  }
  async function acquireDeployLock(source) {
    try { await mkdir(DEPLOY_LOCK_DIR, { mode: 0o700 }) }
    catch (error) { if (error?.code === 'EEXIST') return false; throw error }
    try {
      await writeJsonAtomic(join(DEPLOY_LOCK_DIR, 'owner.json'), { source: String(source || 'source-mutation'), pid: process.pid, startedAt: new Date().toISOString() })
      return true
    } catch (error) {
      await rm(DEPLOY_LOCK_DIR, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }
  async function setDeployLockSource(source) {
    await writeJsonAtomic(join(DEPLOY_LOCK_DIR, 'owner.json'), { source: String(source || 'deployment'), pid: process.pid, startedAt: new Date().toISOString() })
  }
  async function releaseDeployLock() {
    await rm(DEPLOY_LOCK_DIR, { recursive: true, force: true })
  }

  function validUpdateId(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''))
  }

  function uploadDirectory(updateId) {
    if (!validUpdateId(updateId)) throw new Error('Invalid update ID.')
    return join(UPLOADS_DIR, updateId)
  }

  async function currentReleaseDirectory() {
    return realpath(CURRENT_RELEASE)
  }

  async function clearEmptyStaleManualEdits(currentRelease, manual) {
    if (manual?.status !== 'pending' || manual.currentRelease === currentRelease ||
        !Array.isArray(manual.modifiedPaths) || manual.modifiedPaths.length !== 0) return false
    const workspace = String(manual.workspaceRelease || '')
    if (!workspace.startsWith(RELEASES_DIR + sep)) {
      sourcePathError(409, 'MANUAL_WORKSPACE_INVALID', 'The stale source workspace is outside Aharane releases.')
    }
    const actual = await realpath(workspace).catch(() => null)
    if (!actual || !actual.startsWith(RELEASES_DIR + sep) || actual === currentRelease) {
      sourcePathError(409, 'MANUAL_WORKSPACE_MISSING', 'The stale source workspace cannot be safely discarded.')
    }
    await rm(actual, { recursive: true, force: true })
    await rm(MANUAL_EDIT_STATE_FILE, { force: true })
    return true
  }

  async function sourceWorkspaceDirectory() {
    const current = await currentReleaseDirectory()
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (manual?.status !== 'pending') return current
    if (await clearEmptyStaleManualEdits(current, manual)) return current
    const workspace = String(manual.workspaceRelease || '')
    if (!workspace.startsWith(RELEASES_DIR + sep)) {
      sourcePathError(409, 'MANUAL_WORKSPACE_INVALID', 'The saved source workspace is outside Aharane releases.')
    }
    const actual = await realpath(workspace).catch(() => null)
    if (!actual || !actual.startsWith(RELEASES_DIR + sep)) {
      sourcePathError(409, 'MANUAL_WORKSPACE_MISSING', 'The saved source workspace is missing. Discard the pending edits before continuing.')
    }
    return actual
  }

  async function currentBotVersion() {
    try {
      const packageJson = JSON.parse(await readFile(join(await currentReleaseDirectory(), 'package.json'), 'utf8'))
      return String(packageJson.version || 'unknown')
    } catch { return 'unknown' }
  }

  async function currentUpdateState() {
    return await readJsonFile(UPDATE_STATE_FILE) || { status: 'idle' }
  }

  function sourcePathError(status, code, message) {
    throw Object.assign(new Error(message), { status, code })
  }

  async function safeSourceTarget(value, { allowMissing = false } = {}) {
    let relativePath = String(value || '').replace(/^\/+/, '')
    if (!relativePath || relativePath.length > 512) sourcePathError(400, 'PATH_REQUIRED', 'Choose a source file or folder using a path shorter than 512 characters.')
    const normalized = normalizeUpdatePath(relativePath)
    const parts = normalized.path.split('/')
    if (parts.length > 8 || parts.some(part => part.startsWith('.'))) sourcePathError(403, 'PATH_NOT_ALLOWED', 'Hidden files and deeply nested paths are not available in the source editor.')
    if (!SOURCE_DIRS.has(parts[0]) && !(parts.length === 1 && SOURCE_ROOT_FILES.has(parts[0]))) {
      sourcePathError(403, 'PATH_NOT_ALLOWED', 'That path is outside the editable Aharane source workspace.')
    }
    if (parts.length > 1 && SOURCE_ROOT_FILES.has(parts[0])) {
      sourcePathError(403, 'PATH_NOT_ALLOWED', 'A root documentation file cannot contain child paths.')
    }
    const base = await sourceWorkspaceDirectory()
    let full = base
    let info = null
    for (let index = 0; index < parts.length; index += 1) {
      full = join(full, parts[index])
      info = await lstat(full).catch(error => {
        if (error?.code === 'ENOENT') return null
        throw error
      })
      if (!info && (!allowMissing || index < parts.length - 1)) {
        sourcePathError(404, 'FILE_NOT_FOUND', 'The selected source file or folder does not exist.')
      }
      if (info?.isSymbolicLink()) sourcePathError(403, 'SYMLINK_BLOCKED', 'Symbolic links are not available in the source editor.')
      if (info && index < parts.length - 1 && !info.isDirectory()) {
        sourcePathError(400, 'NOT_A_FOLDER', 'A parent path is not a folder.')
      }
    }
    if (info?.isFile() && parts.length > 1 && !SOURCE_EXTENSIONS.has(extname(parts.at(-1)).toLowerCase()) && !isSourceAsset(parts.join('/'))) {
      sourcePathError(403, 'FILE_TYPE_NOT_ALLOWED', 'Only approved text and source files are available in the editor.')
    }
    const relativePathFromRoot = relative(base, full)
    if (!relativePathFromRoot || relativePathFromRoot === '..' || relativePathFromRoot.startsWith('..' + sep) || isAbsolute(relativePathFromRoot)) {
      sourcePathError(403, 'PATH_ESCAPE', 'The selected path is outside Aharane’s release directory.')
    }
    if (info) {
      const actual = await realpath(full)
      const actualRelative = relative(base, actual)
      if (actualRelative === '..' || actualRelative.startsWith('..' + sep) || isAbsolute(actualRelative)) {
        sourcePathError(403, 'PATH_ESCAPE', 'The selected file resolves outside Aharane’s release directory.')
      }
    }
    return { path: normalized.path, parts, full, info, base }
  }

  async function listSourceFiles(relativePath = '') {
    if (!relativePath) {
      // Enumerate the real release root first, then apply the explicit allowlist.
      // The old per-name safeSourceTarget loop silently converted every path error
      // into an empty result, making a healthy release look like an empty Files root.
      const base = await sourceWorkspaceDirectory()
      const rows = await readdir(base, { withFileTypes: true })
      const rootEntries = []
      for (const row of rows) {
        if (row.isSymbolicLink()) continue
        const isFolder = row.isDirectory() && SOURCE_DIRS.has(row.name)
        const isFile = row.isFile() && SOURCE_ROOT_FILES.has(row.name)
        if (!isFolder && !isFile) continue
        const info = await lstat(join(base, row.name)).catch(() => null)
        if (!info || info.isSymbolicLink() || (isFolder && !info.isDirectory()) || (isFile && !info.isFile())) continue
        rootEntries.push({
          name: row.name,
          path: row.name,
          type: isFolder ? 'folder' : 'file',
          size: isFile ? info.size : null,
          modified: info.mtime.toISOString(),
          readOnly: false,
        })
      }
      rootEntries.sort((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder') || a.name.localeCompare(b.name))
      return { path: '', children: rootEntries }
    }

    const parent = await safeSourceTarget(relativePath)
    if (!parent.info.isDirectory()) sourcePathError(400, 'NOT_A_FOLDER', 'Choose a folder to browse.')
    const rows = await readdir(parent.full, { withFileTypes: true })
    const children = []
    for (const row of rows) {
      if (row.name.startsWith('.')) continue
      const childPath = parent.path + '/' + row.name
      const target = await safeSourceTarget(childPath).catch(() => null)
      if (!target?.info || target.info.isSymbolicLink()) continue
      if (target.info.isDirectory()) {
        children.push({ name: row.name, path: childPath, type: 'folder', size: null, modified: target.info.mtime.toISOString(), readOnly: false })
      } else if (target.info.isFile() && (SOURCE_EXTENSIONS.has(extname(row.name).toLowerCase()) || isSourceAsset(target.path))) {
        children.push({
          name: row.name,
          path: childPath,
          type: 'file',
          size: target.info.size,
          modified: target.info.mtime.toISOString(),
          readOnly: false,
        })
      }
    }
    children.sort((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder') || a.name.localeCompare(b.name))
    return { path: parent.path, children: children.slice(0, 500) }
  }

  async function ensureManualEditBackup() {
    const currentRelease = await currentReleaseDirectory()
    const existing = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (existing?.status === 'pending') {
      if (existing.currentRelease !== currentRelease) {
        const cleared = await clearEmptyStaleManualEdits(currentRelease, existing)
        if (!cleared) {
          const workspace = String(existing.workspaceRelease || '')
          const actual = await realpath(workspace).catch(() => null)
          if (!workspace.startsWith(RELEASES_DIR + sep) || !actual ||
              !actual.startsWith(RELEASES_DIR + sep) || actual === currentRelease) {
            sourcePathError(409, 'MANUAL_WORKSPACE_MISSING', 'The older source draft is missing or cannot be safely opened.')
          }
          // Keep the previous draft writable so autosave, rename, move and delete
          // continue to work. Applying it still requires the explicit recovery step.
          return existing
        }
      } else {
        const workspace = String(existing.workspaceRelease || '')
        if (!workspace.startsWith(RELEASES_DIR + sep) || !await stat(workspace).catch(() => null)) {
          sourcePathError(409, 'MANUAL_WORKSPACE_MISSING', 'The saved source workspace is missing. Discard the pending edits before continuing.')
        }
        return existing
      }
    }
    if (!currentRelease.startsWith(RELEASES_DIR + sep)) {
      sourcePathError(409, 'RELEASE_PATH_INVALID', 'The current Aharane release cannot be copied safely.')
    }

    const workspace = join(RELEASES_DIR, `manual-edit-workspace-${Date.now()}-${randomUUID().slice(0, 8)}`)
    await cp(currentRelease, workspace, {
      recursive: true,
      errorOnExist: true,
      force: false,
      filter: source => {
        const segments = source.split(sep)
        return !segments.includes('node_modules') && !segments.includes('.git')
      },
    })
    const modulesPath = join(currentRelease, 'node_modules')
    const modulesInfo = await stat(modulesPath).catch(() => null)
    if (modulesInfo?.isDirectory()) {
      await symlink(await realpath(modulesPath), join(workspace, 'node_modules'), 'dir')
    }

    const state = {
      status: 'pending',
      currentRelease,
      previousRelease: currentRelease,
      workspaceRelease: workspace,
      modifiedPaths: [],
      createdAt: new Date().toISOString(),
    }
    await writeJsonAtomic(MANUAL_EDIT_STATE_FILE, state)
    return state
  }
  async function recoverStaleManualEditWorkspace() {
    const currentRelease = await currentReleaseDirectory()
    const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
    if (manual?.status !== 'pending') {
      sourcePathError(409, 'NO_MANUAL_DRAFT', 'There is no saved Files Manager draft to recover.')
    }
    if (manual.currentRelease === currentRelease) {
      return { ...manual, recovered: false }
    }

    const workspacePath = String(manual.workspaceRelease || '')
    if (!workspacePath.startsWith(RELEASES_DIR + sep)) {
      sourcePathError(409, 'MANUAL_WORKSPACE_INVALID', 'The older source draft is outside Aharane releases.')
    }
    const oldWorkspace = await realpath(workspacePath).catch(() => null)
    if (!oldWorkspace || !oldWorkspace.startsWith(RELEASES_DIR + sep) || oldWorkspace === currentRelease) {
      sourcePathError(409, 'MANUAL_WORKSPACE_MISSING', 'The older source draft is missing or cannot be safely recovered.')
    }

    const newWorkspace = join(RELEASES_DIR, `manual-edit-workspace-recovered-${Date.now()}-${randomUUID().slice(0, 8)}`)
    const allowedActions = new Set([
      'modified-file', 'created-file', 'deleted-file', 'deleted-folder', 'created-folder',
      'renamed-from', 'renamed-to', 'moved-from', 'moved-to',
    ])
    const entries = []
    for (const item of manual.modifiedPaths || []) {
      const action = String(item?.action || '')
      if (!allowedActions.has(action)) {
        sourcePathError(409, 'MANUAL_DRAFT_REVIEW_REQUIRED', 'The older draft contains an operation that needs manual review.')
      }
      const normalized = normalizeUpdatePath(String(item?.path || '')).path
      const parts = normalized.split('/')
      if (parts.length > 8 || parts.some(part => part.startsWith('.') ||
          (!SOURCE_DIRS.has(parts[0]) && !(parts.length === 1 && SOURCE_ROOT_FILES.has(parts[0]))))) {
        sourcePathError(403, 'PATH_NOT_ALLOWED', 'The older draft contains a path outside the editable Aharane source workspace.')
      }
      entries.push({ path: normalized, action })
    }

    async function inspectEntry(root, relativePath) {
      const parts = relativePath.split('/')
      let full = root
      let info = null
      for (let index = 0; index < parts.length; index += 1) {
        full = join(full, parts[index])
        info = await lstat(full).catch(error => error?.code === 'ENOENT' ? null : Promise.reject(error))
        if (!info) return { full, info: null }
        if (info.isSymbolicLink()) {
          sourcePathError(403, 'SYMLINK_BLOCKED', 'A draft recovery path cannot be a symbolic link.')
        }
        if (index < parts.length - 1 && !info.isDirectory()) {
          sourcePathError(409, 'MANUAL_DRAFT_REVIEW_REQUIRED', 'A draft parent path is no longer a folder: ' + relativePath)
        }
      }
      if (info) {
        const actual = await realpath(full)
        const actualRelative = relative(root, actual)
        if (actualRelative === '..' || actualRelative.startsWith('..' + sep) || isAbsolute(actualRelative)) {
          sourcePathError(403, 'PATH_ESCAPE', 'A draft recovery path resolves outside its release directory.')
        }
      }
      return { full, info }
    }

    try {
      await cp(currentRelease, newWorkspace, {
        recursive: true,
        errorOnExist: true,
        force: false,
        filter: source => {
          const segments = source.split(sep)
          return !segments.includes('node_modules') && !segments.includes('.git')
        },
      })
      const modulesPath = join(currentRelease, 'node_modules')
      const modulesInfo = await stat(modulesPath).catch(() => null)
      if (modulesInfo?.isDirectory()) {
        await symlink(await realpath(modulesPath), join(newWorkspace, 'node_modules'), 'dir')
      }

      const ignored = new Set()
      // A deleted directory supersedes every earlier edit below that path.
      // Do not try to replay children that no longer exist in the saved workspace.
      for (const folder of entries.filter(item => item.action === 'deleted-folder')) {
        for (const entry of entries) if (entry.path.startsWith(folder.path + '/')) ignored.add(entry.path)
      }
      const movePairs = []
      const fromEntries = entries.filter(item => ['renamed-from', 'moved-from'].includes(item.action))
      const toEntries = entries.filter(item => ['renamed-to', 'moved-to'].includes(item.action))
      for (const destination of toEntries) {
        const isRename = destination.action === 'renamed-to'
        const candidates = fromEntries.filter(source =>
          !ignored.has(source.path) &&
          source.action === (isRename ? 'renamed-from' : 'moved-from') &&
          (isRename
            ? dirname(source.path) === dirname(destination.path)
            : source.path.split('/').at(-1) === destination.path.split('/').at(-1))
        )
        const stagedDestination = await inspectEntry(oldWorkspace, destination.path)
        if (!stagedDestination.info) continue
        const source = candidates.find(candidate => candidate.path !== destination.path)
        if (!source) continue
        const sourceInDraft = await inspectEntry(oldWorkspace, source.path)
        // The source path has normally disappeared from the staged tree. Its
        // destination contains the complete renamed/moved file or directory.
        if (sourceInDraft.info) continue
        ignored.add(source.path)
        ignored.add(destination.path)
        const isDirectory = stagedDestination.info.isDirectory()
        const covers = path => path === source.path || path === destination.path ||
          (isDirectory && (path.startsWith(source.path + '/') || path.startsWith(destination.path + '/')))
        for (const entry of entries) if (covers(entry.path)) ignored.add(entry.path)
        movePairs.push({ sourcePath: source.path, destinationPath: destination.path, isDirectory })
      }

      const removals = entries.filter(item =>
        !ignored.has(item.path) && ['deleted-file', 'deleted-folder', 'renamed-from', 'moved-from'].includes(item.action)
      )
      const folders = entries.filter(item => !ignored.has(item.path) && item.action === 'created-folder')
      const copies = entries.filter(item =>
        !ignored.has(item.path) && ['modified-file', 'created-file', 'renamed-to', 'moved-to'].includes(item.action)
      )

      async function copyDraftEntry(sourcePath, destinationPath, expectedType = null) {
        const source = await inspectEntry(oldWorkspace, sourcePath)
        if (!source.info || (expectedType === 'file' && !source.info.isFile()) ||
            (expectedType === 'folder' && !source.info.isDirectory())) {
          sourcePathError(409, 'MANUAL_DRAFT_REVIEW_REQUIRED', 'A saved draft item is missing or has the wrong type: ' + sourcePath)
        }
        const target = await inspectEntry(newWorkspace, destinationPath)
        if (target.info) await rm(target.full, { recursive: target.info.isDirectory(), force: true })
        await mkdir(dirname(target.full), { recursive: true, mode: 0o750 })
        const parent = await realpath(dirname(target.full))
        const parentRelative = relative(newWorkspace, parent)
        if (parentRelative === '..' || parentRelative.startsWith('..' + sep) || isAbsolute(parentRelative)) {
          sourcePathError(403, 'PATH_ESCAPE', 'A recovered draft parent resolves outside the current release.')
        }
        await cp(source.full, target.full, { recursive: source.info.isDirectory(), force: true })
      }

      for (const item of removals) {
        const target = await inspectEntry(newWorkspace, item.path)
        if (target.info) await rm(target.full, { recursive: target.info.isDirectory(), force: true })
      }
      for (const item of folders) {
        const target = await inspectEntry(newWorkspace, item.path)
        if (target.info && !target.info.isDirectory()) await rm(target.full, { force: true })
        await mkdir(target.full, { recursive: true, mode: 0o750 })
      }
      for (const pair of movePairs) {
        const target = await inspectEntry(newWorkspace, pair.sourcePath)
        if (target.info) await rm(target.full, { recursive: target.info.isDirectory(), force: true })
        await copyDraftEntry(pair.destinationPath, pair.destinationPath, pair.isDirectory ? 'folder' : 'file')
      }
      for (const item of copies) {
        await copyDraftEntry(item.path, item.path, ['modified-file', 'created-file'].includes(item.action) ? 'file' : null)
      }

      const recovered = {
        ...manual,
        currentRelease,
        previousRelease: currentRelease,
        workspaceRelease: newWorkspace,
        rebasedFrom: manual.currentRelease,
        rebasedAt: new Date().toISOString(),
      }
      await writeJsonAtomic(MANUAL_EDIT_STATE_FILE, recovered)
      await rm(oldWorkspace, { recursive: true, force: true }).catch(() => {})
      return { ...recovered, recovered: true }
    } catch (error) {
      await rm(newWorkspace, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }

  async function recordManualEdits(changes) {
    const state = await ensureManualEditBackup()
    const byPath = new Map((state.modifiedPaths || []).map(item => [item.path, item]))
    const modifiedAt = new Date().toISOString()
    for (const change of changes || []) {
      if (!change?.path || !change?.action) continue
      byPath.set(change.path, { path: change.path, action: change.action, modifiedAt })
    }
    state.modifiedPaths = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
    await writeJsonAtomic(MANUAL_EDIT_STATE_FILE, state)
    return state
  }
  async function recordManualEdit(sourcePath, action) {
    return recordManualEdits([{ path: sourcePath, action }])
  }

  async function validateSourceContent(sourcePath, content, { syntax = true } = {}) {
    if (Buffer.byteLength(content, 'utf8') > MAX_SOURCE_FILE_BYTES) {
      sourcePathError(413, 'FILE_TOO_LARGE', 'Source files must be 512 KB or smaller in the editor.')
    }
    if (!syntax) return
    const extension = extname(sourcePath).toLowerCase()
    if (['.json', '.webmanifest'].includes(extension)) {
      try { JSON.parse(content) }
      catch { sourcePathError(400, 'INVALID_JSON', 'The JSON file is not valid JSON.') }
    }
    if (['.js', '.mjs', '.cjs'].includes(extension)) {
      const temporary = join(UPDATE_DIR, '.source-check-' + randomUUID() + extension)
      try {
        await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        await execFileAsync(process.execPath, ['--check', temporary], { timeout: 10_000, maxBuffer: 32 * 1024 })
      } catch (error) {
        const message = String(error?.stderr || error?.message || 'JavaScript syntax validation failed.')
          .replaceAll(temporary, sourcePath).split('\n').slice(0, 4).join(' ').slice(0, 360)
        sourcePathError(400, 'INVALID_SOURCE_SYNTAX', message || 'JavaScript syntax validation failed.')
      } finally {
        await rm(temporary, { force: true }).catch(() => {})
      }
    }
  }

  async function validateManualEditWorkspaceFiles(workspace, modifiedPaths) {
    const checked = new Set()
    for (const item of modifiedPaths || []) {
      if (!['modified-file', 'created-file', 'renamed-to', 'moved-to'].includes(item?.action)) continue
      const normalized = normalizeUpdatePath(String(item?.path || '')).path
      if (normalized === 'package.json' || normalized === 'package-lock.json') {
        sourcePathError(409, 'DEPENDENCY_UPDATE_REQUIRED', 'Package and dependency manifest changes must be deployed as a validated ZIP update so production dependencies can be installed safely.')
      }
      if (checked.has(normalized)) continue
      checked.add(normalized)
      const parts = normalized.split('/')
      if (!SOURCE_DIRS.has(parts[0]) && !(parts.length === 1 && SOURCE_ROOT_FILES.has(parts[0]))) {
        sourcePathError(403, 'PATH_NOT_ALLOWED', 'A staged file is outside the editable Aharane source workspace.')
      }
      const full = join(workspace, ...parts)
      const info = await lstat(full).catch(error => error?.code === 'ENOENT' ? null : Promise.reject(error))
      if (!info || !info.isFile()) continue
      if (info.isSymbolicLink()) sourcePathError(403, 'SYMLINK_BLOCKED', 'A staged source file cannot be a symbolic link.')
      const extension = extname(normalized).toLowerCase()
      if (['.json', '.webmanifest'].includes(extension)) {
        try { JSON.parse(await readFile(full, 'utf8')) }
        catch { sourcePathError(400, 'INVALID_JSON', 'A staged JSON or web manifest file is not valid JSON: ' + normalized) }
      }
      if (['.js', '.mjs', '.cjs'].includes(extension)) {
        try {
          await execFileAsync(process.execPath, ['--check', full], { cwd: workspace, timeout: 10_000, maxBuffer: 32 * 1024 })
        } catch (error) {
          const message = String(error?.stderr || error?.message || 'JavaScript syntax validation failed.')
            .replaceAll(full, normalized).split('\n').slice(0, 4).join(' ').slice(0, 360)
          sourcePathError(400, 'INVALID_SOURCE_SYNTAX', message || ('JavaScript syntax validation failed: ' + normalized))
        }
      }
    }
  }

  async function assembleUpdateArchive(updateId) {
    const directory = uploadDirectory(updateId)
    const metadata = await readJsonFile(join(directory, 'upload.json'))
    if (!metadata || !['uploading', 'validated'].includes(metadata.status)) {
      throw new Error('Upload a ZIP package before validating it.')
    }
    const archivePath = join(directory, 'update.zip')

    if (metadata.status === 'uploading') {
      await rm(archivePath, { force: true })
      const hash = createHash('sha256')
      let assembledSize = 0
      for (let index = 0; index < metadata.totalChunks; index += 1) {
        const partPath = join(directory, String(index).padStart(5, '0') + '.part')
        const part = await readFile(partPath).catch(() => null)
        if (!part) throw new Error(`ZIP upload is incomplete. Missing chunk ${index + 1} of ${metadata.totalChunks}.`)
        assembledSize += part.length
        hash.update(part)
        await appendFile(archivePath, part, { mode: 0o600 })
      }
      if (assembledSize !== metadata.size || hash.digest('hex') !== metadata.sha256) {
        await rm(archivePath, { force: true })
        throw new Error('The uploaded ZIP failed its size or SHA-256 integrity check.')
      }
    }

    const archiveInfo = await stat(archivePath).catch(() => null)
    if (!archiveInfo?.isFile() || archiveInfo.size !== metadata.size) {
      throw new Error('The stored ZIP package is missing or has an unexpected size.')
    }
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(archivePath)) hash.update(chunk)
    if (hash.digest('hex') !== metadata.sha256) {
      throw new Error('The stored ZIP package failed its SHA-256 integrity check.')
    }

    const inspection = await inspectUpdateArchive(archivePath, { stripRootDirectory: metadata.stripRootDirectory === true })
    const releaseDirectory = await currentReleaseDirectory()
    const changes = await compareUpdateContents(releaseDirectory, inspection.files)
    metadata.status = 'validated'
    metadata.validatedAt = new Date().toISOString()
    metadata.inspection = inspection
    metadata.changes = changes
    metadata.archivePath = archivePath
    await writeJsonAtomic(join(directory, 'upload.json'), metadata)

    if (metadata.totalChunks) {
      for (let index = 0; index < metadata.totalChunks; index += 1) {
        await rm(join(directory, String(index).padStart(5, '0') + '.part'), { force: true })
      }
    }
    return { metadata, inspection, changes }
  }
  async function activatePreparedUpdate(updateId, releaseDirectory, previousRelease, manifest, metadata = {}) {
    const state = {
      status: 'awaiting-healthcheck',
      updateId,
      version: manifest.bot_version,
      source: metadata.source || 'zip',
      sourceRef: metadata.sourceRef || null,
      previousRelease,
      candidateRelease: releaseDirectory,
      startedAt: new Date().toISOString(),
    }
    await writeJsonAtomic(UPDATE_STATE_FILE, state)
    const changeSummary = summarizeUpdateChanges(metadata.changes)
    await deploymentHistory.upsert({ updateId, status: 'awaiting-healthcheck', source: metadata.source || 'zip', sourceRef: metadata.sourceRef || null, version: manifest.bot_version, previousRelease, release: releaseDirectory, startedAt: state.startedAt, changedFiles: changeSummary.changedFiles, changedCount: changeSummary.changedCount })
    const nextLink = join(APP_BASE, '.current-next-' + randomUUID())
    await symlink(releaseDirectory, nextLink, 'dir')
    await rename(nextLink, CURRENT_RELEASE)
    logger.warn({ event: 'update.release-activated', version: manifest.bot_version })
    setTimeout(() => process.exit(1), 350)
  }

  async function prepareAndActivateUpdate(updateId) {
    const directory = uploadDirectory(updateId)
    const metadata = await readJsonFile(join(directory, 'upload.json'))
    let releaseDirectory = ''
    try {
      if (!metadata || metadata.status !== 'validated') throw new Error('The ZIP has not passed validation.')
      const archivePath = join(directory, 'update.zip')
      const inspection = await inspectUpdateArchive(archivePath, { stripRootDirectory: metadata.stripRootDirectory === true })
      if (inspection.manifest.bot_version !== metadata.inspection?.manifest?.bot_version) {
        throw new Error('The validated ZIP changed before deployment.')
      }
      const previousRelease = await currentReleaseDirectory()
      if (!previousRelease.startsWith(RELEASES_DIR + sep)) throw new Error('Current Aharane release is outside its release directory.')
      const version = inspection.manifest.bot_version.replace(/[^0-9A-Za-z.-]/g, '-')
      releaseDirectory = join(RELEASES_DIR, `zip-${version}-${Date.now()}-${updateId.slice(0, 8)}`)
      await mkdir(RELEASES_DIR, { recursive: true, mode: 0o750 })
      await mkdir(releaseDirectory, { mode: 0o750 })
      await extractUpdateArchive(archivePath, releaseDirectory, { stripRootDirectory: metadata.stripRootDirectory === true })

      const packageJson = JSON.parse(await readFile(join(releaseDirectory, 'package.json'), 'utf8'))
      const hasLockfile = Boolean(await stat(join(releaseDirectory, 'package-lock.json')).catch(() => null))
      const installArgs = hasLockfile
        ? ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund']
        : ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund']
      await execFileAsync('npm', installArgs, {
        cwd: releaseDirectory,
        timeout: 6 * 60 * 1000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          PATH: process.env.PATH || '/usr/bin:/bin',
          HOME: DATA_DIR,
          NODE_ENV: 'production',
          NPM_CONFIG_CACHE: join(UPDATE_DIR, 'npm-cache'),
          NPM_CONFIG_IGNORE_SCRIPTS: 'true',
          NPM_CONFIG_FUND: 'false',
          NPM_CONFIG_AUDIT: 'false',
        },
      })
      await execFileAsync(process.execPath, ['--check', join(releaseDirectory, 'src/index.js')], {
        cwd: releaseDirectory,
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
      })
      const deployedRef = metadata.source === 'github' && /^[a-f0-9]{40,64}$/i.test(String(metadata.sourceRef?.sha || ''))
        ? `github:${metadata.sourceRef.owner}/${metadata.sourceRef.repo}@${metadata.sourceRef.sha.toLowerCase()}\n`
        : `zip:${inspection.manifest.bot_version}\n`
      await writeFile(join(releaseDirectory, '.deployed-source-ref'), deployedRef, { mode: 0o440 })
      await activatePreparedUpdate(updateId, releaseDirectory, previousRelease, inspection.manifest, metadata)
    } catch (error) {
      if (releaseDirectory) await rm(releaseDirectory, { recursive: true, force: true }).catch(() => {})
      const failedState = { status: 'failed', source: metadata?.source || 'zip', sourceRef: metadata?.sourceRef || null, updateId, version: metadata?.inspection?.manifest?.bot_version || null, message: String(error?.message || 'Update preparation failed').slice(0, 300), finishedAt: new Date().toISOString() }
      await writeJsonAtomic(UPDATE_STATE_FILE, failedState).catch(() => {})
      await deploymentHistory.upsert({ ...failedState, release: releaseDirectory }).catch(() => {})
      logger.error({ event: 'update.preparation-failed', message: String(error?.message || 'unknown').slice(0, 200) })
      ctx.updateInProgress = false
      await releaseDeployLock().catch(() => {})
    }
  }

  function serializeSourceMutations(req, res, next) {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
    const previous = ctx.sourceMutationTail
    let release
    ctx.sourceMutationTail = new Promise(resolve => { release = resolve })
    previous.then(async () => {
      let finished = false
      let lockAcquired = false
      const unlock = async () => {
        if (finished) return
        finished = true
        if (lockAcquired && !req.keepDeployLock) await releaseDeployLock().catch(() => {})
        release()
      }
      res.once('finish', () => { void unlock() })
      res.once('close', () => { void unlock() })
      if (ctx.updateInProgress) {
        res.status(409).json({ ok: false, error: 'Aharane is applying or deploying source changes. Try again when it is healthy.' })
        await unlock()
        return
      }
      try {
        lockAcquired = await acquireDeployLock('source-mutation')
        if (!lockAcquired) {
          res.status(409).json({ ok: false, error: 'Another Aharane deployment is in progress. Wait for its health check to finish.' })
          await unlock()
          return
        }
        req.deployLockAcquired = true
        next()
      } catch (error) {
        await unlock()
        next(error)
      }
    }).catch(error => {
      release()
      next(error)
    })
  }

  return { assembleUpdateArchive, currentBotVersion, currentReleaseDirectory, currentUpdateState, deploymentHistory, ensureManualEditBackup, listSourceFiles, prepareAndActivateUpdate, readJsonFile, recordManualEdit, recordManualEdits, recoverStaleManualEditWorkspace, releaseDeployLock, safeSourceTarget, serializeSourceMutations, setDeployLockSource, sourcePathError, sourceWorkspaceDirectory, uploadDirectory, validUpdateId, validateManualEditWorkspaceFiles, validateSourceContent, writeJsonAtomic }
}
