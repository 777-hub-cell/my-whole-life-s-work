import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DATA_DIR, MANUAL_EDIT_STATE_FILE, UPDATE_STATE_FILE, logger } from '../config.js'
import { MAX_ARCHIVE_BYTES } from '../update-manager.js'
import { createGitHubSourceService, parseInstalledGitHubRef } from '../github-source-service.js'

export function registerGitHubSourceRoutes(app, ctx) {
  const {
    assembleUpdateArchive,
    currentReleaseDirectory,
    currentBotVersion,
    readJsonFile,
    requireAdmin,
    serializeSourceMutations,
    setDeployLockSource,
    releaseDeployLock,
    uploadDirectory,
    validUpdateId,
    writeJsonAtomic,
    prepareAndActivateUpdate,
  } = ctx
  const github = createGitHubSourceService({ dataDir: DATA_DIR, maxArchiveBytes: MAX_ARCHIVE_BYTES })

  async function installedSource() {
    const release = await currentReleaseDirectory()
    let raw = ''
    try { raw = await readFile(join(release, '.deployed-source-ref'), 'utf8') } catch {}
    return parseInstalledGitHubRef(raw)
  }

  app.get('/api/github-source/status', requireAdmin, async (_req, res) => {
    try {
      const config = await github.status()
      const installed = await installedSource()
      const currentVersion = await currentBotVersion()
      if (!config.configured || !config.tokenConfigured) {
        return res.json({ ok: true, github: config, installed, currentVersion, latest: null, updateAvailable: false })
      }
      try {
        const latest = await github.latestCommit()
        res.json({
          ok: true,
          github: config,
          installed,
          currentVersion,
          latest: latest.commit,
          latestError: '',
          updateAvailable: !installed || installed.owner.toLowerCase() !== config.owner.toLowerCase() ||
            installed.repo.toLowerCase() !== config.repo.toLowerCase() || installed.sha !== latest.commit.sha,
        })
      } catch (error) {
        // Keep the saved repository settings visible even when GitHub is offline,
        // rate-limited, or the token needs replacing.
        res.json({
          ok: true,
          github: config,
          installed,
          currentVersion,
          latest: null,
          latestError: String(error?.message || 'GitHub source status is unavailable.').slice(0, 240),
          updateAvailable: null,
        })
      }
    } catch (error) {
      res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'Could not read GitHub source status.') })
    }
  })

  app.put('/api/github-source/config', requireAdmin, serializeSourceMutations, async (req, res) => {
    try {
      const config = await github.saveConfig(req.body || {})
      res.json({ ok: true, github: config, message: 'GitHub connection settings saved. The token remains on the server.' })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not save GitHub settings.') })
    }
  })

  app.post('/api/github-source/test', requireAdmin, async (_req, res) => {
    try { res.json(await github.testConnection()) }
    catch (error) { res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'GitHub connection test failed.') }) }
  })

  app.post('/api/github-source/credential/remove', requireAdmin, serializeSourceMutations, async (_req, res) => {
    try {
      const current = await github.readStoredConfig()
      const config = await github.saveConfig({ ...current, removeToken: true })
      res.json({ ok: true, github: config, message: 'The GitHub token was removed from Aharane’s server-side settings.' })
    } catch (error) {
      res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'Could not remove the GitHub token.') })
    }
  })

  app.post('/api/github-source/update', requireAdmin, serializeSourceMutations, async (req, res) => {
    let handedToUpdateService = false
    let updateId = ''
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'Another Aharane deployment is already running.' })
      const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
      if (manual?.status === 'pending') {
        return res.status(409).json({ ok: false, error: 'Apply or discard the saved Files Manager draft before updating from GitHub.' })
      }
      if (!req.deployLockAcquired) return res.status(409).json({ ok: false, error: 'Could not acquire the Aharane deployment lock. Retry when no other operation is running.' })

      const latest = await github.latestCommit()
      const installed = await installedSource()
      if (installed && installed.owner.toLowerCase() === latest.config.owner.toLowerCase() &&
          installed.repo.toLowerCase() === latest.config.repo.toLowerCase() && installed.sha === latest.commit.sha) {
        return res.json({ ok: true, status: 'current', latest: latest.commit, currentVersion: await currentBotVersion(), message: 'Aharane is already on the latest GitHub commit.' })
      }

      updateId = randomUUID()
      ctx.updateInProgress = true
      await setDeployLockSource('github-source')
      await writeJsonAtomic(UPDATE_STATE_FILE, {
        status: 'downloading',
        source: 'github',
        updateId,
        version: null,
        sourceRef: { owner: latest.config.owner, repo: latest.config.repo, branch: latest.config.branch, sha: latest.commit.sha, message: latest.commit.message, url: latest.commit.url },
        startedAt: new Date().toISOString(),
      })
      req.keepDeployLock = true
      res.status(202).json({
        ok: true,
        status: 'downloading',
        updateId,
        latest: latest.commit,
        message: 'Aharane is downloading and validating the latest source before preparing the new release.',
      })
      setImmediate(() => {
        void runGitHubUpdate({ latest, updateId }).catch(async error => {
          logger.error({ event: 'github-source.update-failed', message: String(error?.message || 'unknown').slice(0, 220) })
          await writeJsonAtomic(UPDATE_STATE_FILE, {
            status: 'failed', source: 'github', updateId,
            sourceRef: { owner: latest.config.owner, repo: latest.config.repo, branch: latest.config.branch, sha: latest.commit.sha },
            message: String(error?.message || 'GitHub source update failed.').slice(0, 300),
            finishedAt: new Date().toISOString(),
          }).catch(() => {})
          ctx.updateInProgress = false
          await releaseDeployLock().catch(() => {})
          if (validUpdateId(updateId)) await rm(uploadDirectory(updateId), { recursive: true, force: true }).catch(() => {})
        })
      })
      handedToUpdateService = true
    } catch (error) {
      if (updateId && !handedToUpdateService) await rm(uploadDirectory(updateId), { recursive: true, force: true }).catch(() => {})
      if (ctx.updateInProgress && !handedToUpdateService) ctx.updateInProgress = false
      res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'Could not start the GitHub source update.') })
    }

    async function runGitHubUpdate({ latest, updateId }) {
      const directory = uploadDirectory(updateId)
      await mkdir(directory, { recursive: true, mode: 0o700 })
      const archivePath = join(directory, 'update.zip')
      const download = await github.downloadArchive({ sha: latest.commit.sha, destination: archivePath })
      const metadata = {
        updateId,
        filename: `github-${latest.commit.sha.slice(0, 12)}.zip`,
        size: download.size,
        sha256: download.sha256,
        totalChunks: 0,
        status: 'validated',
        source: 'github',
        stripRootDirectory: true,
        sourceRef: {
          owner: latest.config.owner,
          repo: latest.config.repo,
          branch: latest.config.branch,
          sha: latest.commit.sha,
          message: latest.commit.message,
          url: latest.commit.url,
        },
        createdAt: new Date().toISOString(),
      }
      await writeJsonAtomic(join(directory, 'upload.json'), metadata)
      await writeJsonAtomic(UPDATE_STATE_FILE, { status: 'validating', source: 'github', updateId, sourceRef: metadata.sourceRef, startedAt: metadata.createdAt })
      await assembleUpdateArchive(updateId)
      await writeJsonAtomic(UPDATE_STATE_FILE, {
        status: 'preparing', source: 'github', updateId,
        version: (await readJsonFile(join(directory, 'upload.json')))?.inspection?.manifest?.bot_version || null,
        sourceRef: metadata.sourceRef,
        startedAt: metadata.createdAt,
      })
      handedToUpdateService = true
      await prepareAndActivateUpdate(updateId)
    }
  })
}
