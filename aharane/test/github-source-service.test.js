import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGitHubSourceService, parseInstalledGitHubRef } from '../src/github-source-service.js'

const token = 'github_pat_' + 'a'.repeat(42)
const sha = 'a'.repeat(40)

async function withService(fetchImpl, run) {
  const directory = await mkdtemp(join(tmpdir(), 'aharane-github-test-'))
  try {
    const service = createGitHubSourceService({ dataDir: directory, fetchImpl })
    await run(service, directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('stores repository configuration without exposing the token in status', async () => {
  await withService(async () => new Response('{}', { status: 200 }), async (service, directory) => {
    const saved = await service.saveConfig({ owner: '777-hub-cell', repo: 'aharane', branch: 'main', token })
    assert.equal(saved.configured, true)
    assert.equal(saved.tokenConfigured, true)
    assert.equal('token' in saved, false)
    const status = await service.status()
    assert.deepEqual(status, saved)
    const tokenPath = join(directory, 'github-source.json')
    const onDisk = JSON.parse(await readFile(tokenPath, 'utf8'))
    assert.equal(onDisk.token, token)
    assert.equal((await stat(tokenPath)).mode & 0o777, 0o600)
  })
})

test('keeps an existing token when the settings form submits an empty token field', async () => {
  await withService(async () => new Response('{}', { status: 200 }), async service => {
    await service.saveConfig({ owner: 'owner-name', repo: 'aharane', token })
    const updated = await service.saveConfig({ owner: 'owner-name', repo: 'aharane', branch: 'main', token: '' })
    assert.equal(updated.tokenConfigured, true)
  })
})

test('validates repository and branch values before persisting', async () => {
  await withService(async () => new Response('{}', { status: 200 }), async service => {
    await assert.rejects(service.saveConfig({ owner: 'bad/owner', repo: 'aharane', token }), /valid GitHub owner/)
    await assert.rejects(service.saveConfig({ owner: 'owner', repo: 'aharane', branch: '../main', token }), /valid Git branch/)
    await assert.rejects(service.saveConfig({ owner: 'owner', repo: 'aharane', token: 'too-short' }), /token format/)
  })
})

test('tests a connection using the selected branch and returns the exact commit SHA', async () => {
  let requested = ''
  await withService(async (url, options) => {
    requested = String(url)
    assert.equal(options.headers.Authorization, `Bearer ${token}`)
    return new Response(JSON.stringify({
      sha,
      html_url: 'https://github.com/owner/aharane/commit/' + sha,
      commit: { message: 'Release source', author: { date: '2026-12-06T00:00:00Z' } },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }, async service => {
    await service.saveConfig({ owner: 'owner', repo: 'aharane', branch: 'main', token })
    const result = await service.testConnection()
    assert.equal(requested, 'https://api.github.com/repos/owner/aharane/commits/main')
    assert.equal(result.latestCommit.sha, sha)
    assert.equal(result.latestCommit.message, 'Release source')
  })
})

test('does not expose a rejected token in connection errors', async () => {
  await withService(async () => new Response('bad credentials', { status: 401 }), async service => {
    await service.saveConfig({ owner: 'owner', repo: 'aharane', token })
    await assert.rejects(service.testConnection(), error => {
      assert.match(error.message, /GitHub rejected the token/)
      assert.equal(error.message.includes(token), false)
      return error.status === 401
    })
  })
})

test('recognizes only a full installed GitHub source reference', () => {
  assert.deepEqual(parseInstalledGitHubRef(`github:777-hub-cell/aharane@${sha}`), {
    owner: '777-hub-cell', repo: 'aharane', sha,
  })
  assert.equal(parseInstalledGitHubRef('zip:0.1.0'), null)
  assert.equal(parseInstalledGitHubRef('github:owner/repo@short'), null)
})

test('downloads a commit-pinned archive without forwarding the token to the archive host', async () => {
  const bytes = Buffer.from('mock zip payload that is long enough')
  const requests = []
  await withService(async (url, options) => {
    requests.push({ url: String(url), options })
    if (requests.length === 1) {
      assert.match(String(url), new RegExp('/zipball/' + sha + '$'))
      assert.equal(options.redirect, 'manual')
      assert.equal(options.headers.Authorization, `Bearer ${token}`)
      return new Response(null, { status: 302, headers: { Location: 'https://codeload.github.com/owner/aharane/legacy.zip/' + sha } })
    }
    assert.equal(new URL(String(url)).hostname, 'codeload.github.com')
    assert.equal(options.redirect, 'error')
    assert.equal('Authorization' in options.headers, false)
    return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } })
  }, async (service, directory) => {
    await service.saveConfig({ owner: 'owner', repo: 'aharane', token })
    const target = join(directory, 'updates', 'commit.zip')
    const result = await service.downloadArchive({ sha, destination: target })
    assert.equal(result.size, bytes.length)
    assert.equal(result.sha256.length, 64)
    assert.deepEqual(await readFile(target), bytes)
    assert.equal(requests.length, 2)
  })
})


test('rejects an archive redirect to an unapproved host before making a second request', async () => {
  let calls = 0
  await withService(async () => {
    calls += 1
    return new Response(null, { status: 302, headers: { Location: 'https://example.invalid/archive.zip' } })
  }, async service => {
    await service.saveConfig({ owner: 'owner', repo: 'aharane', token })
    await assert.rejects(service.downloadArchive({ sha, destination: '/tmp/should-not-be-created.zip' }), /unexpected host/)
    assert.equal(calls, 1)
  })
})

test('rejects a GitHub archive that exceeds the configured size limit', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aharane-github-size-test-'))
  try {
    const limitedService = createGitHubSourceService({
      dataDir: directory,
      maxArchiveBytes: 24,
      fetchImpl: async () => new Response(Buffer.alloc(40), { status: 200, headers: { 'content-length': '40' } }),
    })
    await limitedService.saveConfig({ owner: 'owner', repo: 'aharane', token })
    await assert.rejects(limitedService.downloadArchive({ sha, destination: join(directory, 'archive.zip') }), /50 MB update limit/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
