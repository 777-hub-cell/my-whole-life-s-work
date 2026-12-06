import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const API_ROOT = 'https://api.github.com'
const ALLOWED_ARCHIVE_HOSTS = new Set(['codeload.github.com'])
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/
const REPO_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/
const BRANCH_PATTERN = /^(?!\.)(?!.*\.\.)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._/-]{1,100}$/
const TOKEN_PATTERN = /^[A-Za-z0-9_]{20,255}$/
const SHA_PATTERN = /^[a-f0-9]{40,64}$/i

function cleanError(status, message) {
  return Object.assign(new Error(message), { status })
}

function assertConfig(value) {
  const owner = String(value?.owner || '').trim()
  const repo = String(value?.repo || '').trim()
  const branch = String(value?.branch || 'main').trim()
  const token = String(value?.token || '').trim()
  if (!OWNER_PATTERN.test(owner)) throw cleanError(400, 'Enter a valid GitHub owner or organization name.')
  if (!REPO_PATTERN.test(repo) || repo === '.' || repo === '..') throw cleanError(400, 'Enter a valid GitHub repository name.')
  if (!BRANCH_PATTERN.test(branch)) throw cleanError(400, 'Enter a valid Git branch name.')
  if (token && !TOKEN_PATTERN.test(token)) throw cleanError(400, 'The GitHub token format is invalid.')
  return { owner, repo, branch, token }
}

function safeCommit(commit) {
  const sha = String(commit?.sha || '').toLowerCase()
  if (!SHA_PATTERN.test(sha)) throw cleanError(502, 'GitHub did not return a valid commit SHA.')
  return {
    sha,
    message: String(commit?.commit?.message || '').split('\n')[0].slice(0, 240),
    committedAt: commit?.commit?.committer?.date || commit?.commit?.author?.date || null,
    url: typeof commit?.html_url === 'string' ? commit.html_url : null,
  }
}

async function hashFile(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export function parseInstalledGitHubRef(value) {
  const match = String(value || '').trim().match(/^github:([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})@([a-f0-9]{40,64})$/i)
  if (!match) return null
  return { owner: match[1], repo: match[2], sha: match[3].toLowerCase() }
}

/**
 * Stores the GitHub read token outside the public ENV editor and exposes only
 * non-secret metadata to callers. The caller supplies a private data directory.
 */
export function createGitHubSourceService({ dataDir, maxArchiveBytes = 50 * 1024 * 1024, fetchImpl = globalThis.fetch }) {
  if (!dataDir || typeof fetchImpl !== 'function') throw new TypeError('A data directory and fetch implementation are required.')
  const configFile = `${dataDir}/github-source.json`

  async function readStoredConfig() {
    try {
      const parsed = JSON.parse(await readFile(configFile, 'utf8'))
      return assertConfig(parsed)
    } catch (error) {
      if (error?.code === 'ENOENT') return { owner: '', repo: '', branch: 'main', token: '' }
      if (error?.status) throw error
      throw cleanError(500, 'The saved GitHub connection settings could not be read. Reconfigure the connection.')
    }
  }

  async function writeStoredConfig(config) {
    await mkdir(dirname(configFile), { recursive: true, mode: 0o700 })
    const temporary = `${configFile}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(config, null, 2), { flag: 'wx', mode: 0o600 })
      await rename(temporary, configFile)
    } finally {
      await rm(temporary, { force: true }).catch(() => {})
    }
  }

  async function saveConfig(input = {}) {
    const existing = await readStoredConfig()
    const next = {
      owner: input.owner === undefined ? existing.owner : input.owner,
      repo: input.repo === undefined ? existing.repo : input.repo,
      branch: input.branch === undefined ? existing.branch : input.branch,
      token: input.removeToken === true
        ? ''
        : (typeof input.token === 'string' && input.token.trim() ? input.token.trim() : existing.token),
    }
    const validated = assertConfig(next)
    await writeStoredConfig(validated)
    return publicConfig(validated)
  }

  function publicConfig(config) {
    return {
      configured: Boolean(config.owner && config.repo),
      tokenConfigured: Boolean(config.token),
      owner: config.owner,
      repo: config.repo,
      branch: config.branch,
    }
  }

  async function apiJson(config, pathname, timeoutMs = 20_000) {
    if (!config.token) throw cleanError(409, 'Add a GitHub read-only token to connect this private repository.')
    let response
    try {
      response = await fetchImpl(`${API_ROOT}${pathname}`, {
        method: 'GET',
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${config.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Aharane-Control-Centre',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw cleanError(503, 'Aharane could not reach GitHub. Check the server network connection and try again.')
    }
    if (response.status === 401) throw cleanError(401, 'GitHub rejected the token. Replace it with a valid read-only token for this repository.')
    if (response.status === 403) throw cleanError(403, 'GitHub denied access or rate-limited this request. Check the token’s repository Contents read permission.')
    if (response.status === 404) throw cleanError(404, 'GitHub could not find this repository or branch. Check the owner, repository, branch, and token access.')
    if (!response.ok) throw cleanError(response.status >= 500 ? 503 : 502, `GitHub returned HTTP ${response.status}. Try again later.`)
    try { return await response.json() }
    catch { throw cleanError(502, 'GitHub returned an unreadable response.') }
  }

  async function latestCommit() {
    const config = await readStoredConfig()
    if (!config.owner || !config.repo || !config.token) {
      throw cleanError(409, 'Configure the private GitHub repository and read-only token first.')
    }
    const owner = encodeURIComponent(config.owner)
    const repo = encodeURIComponent(config.repo)
    const branch = encodeURIComponent(config.branch)
    const payload = await apiJson(config, `/repos/${owner}/${repo}/commits/${branch}`)
    return { config: publicConfig(config), commit: safeCommit(payload) }
  }

  async function testConnection() {
    const latest = await latestCommit()
    return {
      ok: true,
      repository: `${latest.config.owner}/${latest.config.repo}`,
      branch: latest.config.branch,
      latestCommit: latest.commit,
    }
  }

  async function downloadArchive({ sha, destination }) {
    const config = await readStoredConfig()
    if (!config.owner || !config.repo || !config.token) {
      throw cleanError(409, 'Configure the private GitHub repository and read-only token first.')
    }
    const commitSha = String(sha || '').toLowerCase()
    if (!SHA_PATTERN.test(commitSha)) throw cleanError(400, 'A full GitHub commit SHA is required for a source update.')
    if (typeof destination !== 'string' || !destination) throw new TypeError('A destination path is required.')

    const owner = encodeURIComponent(config.owner)
    const repo = encodeURIComponent(config.repo)
    const endpoint = `${API_ROOT}/repos/${owner}/${repo}/zipball/${commitSha}`
    let response
    let archiveUrl = endpoint
    try {
      const redirectResponse = await fetchImpl(endpoint, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${config.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Aharane-Control-Centre',
        },
        signal: AbortSignal.timeout(90_000),
      })
      if ([301, 302, 303, 307, 308].includes(redirectResponse.status)) {
        const location = redirectResponse.headers.get('location')
        await redirectResponse.body?.cancel().catch(() => {})
        if (!location) throw cleanError(502, 'GitHub did not provide a source archive download location.')
        let target
        try { target = new URL(location, endpoint) } catch { throw cleanError(502, 'GitHub returned an invalid source archive location.') }
        if (target.protocol !== 'https:' || !ALLOWED_ARCHIVE_HOSTS.has(target.hostname.toLowerCase()) || target.username || target.password) {
          throw cleanError(502, 'GitHub redirected the source archive to an unexpected host.')
        }
        archiveUrl = target.toString()
        // Do not forward the repository token to the temporary signed archive URL.
        response = await fetchImpl(archiveUrl, {
          method: 'GET',
          redirect: 'error',
          headers: {
            Accept: 'application/zip',
            'User-Agent': 'Aharane-Control-Centre',
          },
          signal: AbortSignal.timeout(90_000),
        })
      } else {
        response = redirectResponse
      }
    } catch (error) {
      if (error?.status) throw error
      throw cleanError(503, 'Aharane could not download the GitHub source archive. Check the server network connection and try again.')
    }
    if (!response.ok) {
      if (response.status === 401) throw cleanError(401, 'GitHub rejected the saved token. Replace it and retry the update.')
      if (response.status === 403) throw cleanError(403, 'GitHub denied the source download. Check the token’s Contents read permission.')
      if (response.status === 404) throw cleanError(404, 'The selected GitHub commit is no longer available to this repository connection.')
      throw cleanError(response.status >= 500 ? 503 : 502, `GitHub source download failed with HTTP ${response.status}.`)
    }

    let finalHost = ''
    try { finalHost = new URL(response.url || archiveUrl).hostname.toLowerCase() } catch {}
    if (finalHost !== 'api.github.com' && !ALLOWED_ARCHIVE_HOSTS.has(finalHost)) {
      await response.body?.cancel().catch(() => {})
      throw cleanError(502, 'GitHub redirected the source archive to an unexpected host.')
    }
    const declaredLength = Number(response.headers.get('content-length') || 0)
    if (declaredLength > maxArchiveBytes) {
      await response.body?.cancel().catch(() => {})
      throw cleanError(413, 'The GitHub source archive exceeds Aharane’s 50 MB update limit.')
    }
    if (!response.body) throw cleanError(502, 'GitHub returned an empty source archive.')

    let received = 0
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length
        if (received > maxArchiveBytes) callback(cleanError(413, 'The GitHub source archive exceeds Aharane’s 50 MB update limit.'))
        else callback(null, chunk)
      },
    })
    try {
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 })
      await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(destination, { flags: 'wx', mode: 0o600 }))
      const info = await stat(destination)
      if (!info.isFile() || info.size < 22 || info.size > maxArchiveBytes) {
        throw cleanError(400, 'GitHub returned an invalid or oversized source archive.')
      }
      return { size: info.size, sha256: await hashFile(destination) }
    } catch (error) {
      await rm(destination, { force: true }).catch(() => {})
      if (error?.status) throw error
      throw cleanError(502, 'The GitHub source archive could not be saved safely.')
    }
  }

  async function status() {
    const config = await readStoredConfig()
    return publicConfig(config)
  }

  return { downloadArchive, latestCommit, readStoredConfig, saveConfig, status, testConnection }
}
