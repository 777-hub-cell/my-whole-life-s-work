import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { activeLibraryRelease, previewLibraryOverrides, setActiveLibraryRelease } from './library-catalogue.js'

/**
 * Owner-controlled authoring flow for the unified Library.
 *
 * A publication is a set of declarative overrides (name, description, category,
 * deprecation, node configuration fields) layered over the built-in reviewed
 * definitions. It can never add handlers, ports or capabilities: those come from
 * trusted server code. Drafts are staged, validated by the same strict schema the
 * catalogue uses, and published as immutable, monotonically numbered releases.
 * Reverting never edits history; it publishes a new release that repeats an older one.
 */
const FILE_VERSION = 1
const MAX_DRAFTS = 50
const MAX_NOTE = 500

export class LibraryPublishError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'LibraryPublishError'
    this.code = code
    this.status = status
  }
}

const sortKeys = value => Array.isArray(value) ? value.map(sortKeys)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]))
    : value
const canonical = value => JSON.stringify(sortKeys(value))
const sha256 = value => createHash('sha256').update(canonical(value), 'utf8').digest('hex')
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(deepFreeze)
  }
  return value
}
const note = value => {
  const text = String(value ?? '').trim()
  if (text.length > MAX_NOTE) throw new LibraryPublishError('NOTE_TOO_LONG', 'The note must be at most ' + MAX_NOTE + ' characters.')
  return text
}

export function createLibraryPublisher({ dataDir, logger = { warn() {} }, now = () => new Date() } = {}) {
  if (!dataDir) throw new Error('A data directory is required for Library publications.')
  const file = join(dataDir, 'library-publications.json')
  let state = { version: FILE_VERSION, drafts: {}, releases: [] }
  let queue = Promise.resolve()
  const exclusive = task => {
    const run = queue.then(task)
    queue = run.catch(() => {})
    return run
  }
  const latestSequence = () => state.releases.length ? state.releases[state.releases.length - 1].sequence : 0

  function validated(overrides) {
    try {
      return previewLibraryOverrides(overrides)
    } catch (error) {
      throw new LibraryPublishError('INVALID_PUBLICATION', String(error.message).replace(/^Invalid Library catalogue: /, 'Invalid publication: '))
    }
  }

  async function persist(next) {
    await mkdir(dataDir, { recursive: true, mode: 0o700 })
    const temporary = file + '.' + process.pid + '.tmp'
    await writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 })
    await rename(temporary, file)
    state = next
  }

  /** Reads saved publications and activates the newest release that still passes validation and its integrity hash. */
  async function load() {
    let saved
    try {
      saved = JSON.parse(await readFile(file, 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT') logger.warn({ err: error?.message }, 'Library publications could not be read; built-in definitions stay active.')
      return { activeSequence: 0, latestSequence: 0, skipped: [] }
    }
    const releases = Array.isArray(saved?.releases) ? saved.releases : []
    state = {
      version: FILE_VERSION,
      drafts: saved?.drafts && typeof saved.drafts === 'object' && !Array.isArray(saved.drafts) ? saved.drafts : {},
      releases: releases.map(deepFreeze),
    }
    const skipped = []
    for (const release of [...state.releases].reverse()) {
      try {
        if (!Number.isSafeInteger(release.sequence) || release.overridesSha256 !== sha256(release.overrides)) throw new Error('integrity check failed')
        setActiveLibraryRelease({ sequence: release.sequence, overrides: release.overrides })
        break
      } catch (error) {
        skipped.push({ sequence: release?.sequence ?? null, reason: String(error.message) })
        logger.warn({ sequence: release?.sequence, reason: String(error.message) }, 'Skipped an invalid saved Library release.')
      }
    }
    return { activeSequence: activeLibraryRelease().sequence, latestSequence: latestSequence(), skipped }
  }

  const status = () => ({ activeSequence: activeLibraryRelease().sequence, latestSequence: latestSequence(), draftCount: Object.keys(state.drafts).length })
  const summary = release => ({
    sequence: release.sequence, parentSequence: release.parentSequence, kind: release.kind, revertedTo: release.revertedTo ?? null,
    publishedAt: release.publishedAt, publishedBy: release.publishedBy, note: release.note,
    assetsChanged: Object.keys(release.overrides).length, catalogueVersions: release.catalogueVersions, overridesSha256: release.overridesSha256,
  })

  function saveDraft({ overrides, note: text, actor = 'admin' } = {}) {
    return exclusive(async () => {
      const catalogueVersions = validated(overrides)
      if (Object.keys(state.drafts).length >= MAX_DRAFTS) throw new LibraryPublishError('TOO_MANY_DRAFTS', 'Delete an old draft before saving another.', 409)
      const draft = {
        id: randomUUID(), createdAt: now().toISOString(), createdBy: String(actor).slice(0, 80), note: note(text),
        baseSequence: latestSequence(), overrides: structuredClone(overrides), overridesSha256: sha256(overrides), catalogueVersions,
      }
      await persist({ ...state, drafts: { ...state.drafts, [draft.id]: draft } })
      return draft
    })
  }

  const listDrafts = () => Object.values(state.drafts).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1)

  function deleteDraft(id) {
    return exclusive(async () => {
      if (!Object.hasOwn(state.drafts, id)) throw new LibraryPublishError('DRAFT_NOT_FOUND', 'That draft does not exist.', 404)
      const { [id]: _removed, ...drafts } = state.drafts
      await persist({ ...state, drafts })
      return { deleted: id }
    })
  }

  async function release({ kind, overrides, expectedSequence, actor, text, revertedTo, draftId }) {
    if (!Number.isSafeInteger(expectedSequence)) throw new LibraryPublishError('EXPECTED_SEQUENCE_REQUIRED', 'expectedSequence must be the latest release number you reviewed.')
    if (expectedSequence !== latestSequence()) {
      throw new LibraryPublishError('STALE_RELEASE', 'Another release was published after the one you reviewed (latest is ' + latestSequence() + ').', 409)
    }
    const catalogueVersions = validated(overrides)
    const published = deepFreeze({
      sequence: latestSequence() + 1, parentSequence: latestSequence(), kind, revertedTo: revertedTo ?? null,
      publishedAt: now().toISOString(), publishedBy: String(actor).slice(0, 80), note: note(text),
      overrides: structuredClone(overrides), overridesSha256: sha256(overrides), catalogueVersions,
    })
    const drafts = { ...state.drafts }
    if (draftId) delete drafts[draftId]
    // Persist first: a release that is not on disk must never be active.
    await persist({ ...state, drafts, releases: [...state.releases, published] })
    setActiveLibraryRelease({ sequence: published.sequence, overrides: published.overrides })
    return published
  }

  function publish({ draftId, expectedSequence, actor = 'admin' } = {}) {
    return exclusive(async () => {
      const draft = state.drafts[draftId]
      if (!draft) throw new LibraryPublishError('DRAFT_NOT_FOUND', 'That draft does not exist or was already published.', 404)
      return summary(await release({ kind: 'publish', overrides: draft.overrides, expectedSequence, actor, text: draft.note, draftId }))
    })
  }

  /** Sequence 0 means "the built-in definitions with no overrides". */
  function revert({ sequence, expectedSequence, actor = 'admin' } = {}) {
    return exclusive(async () => {
      const target = sequence === 0 ? { overrides: {} } : state.releases.find(row => row.sequence === sequence)
      if (!target) throw new LibraryPublishError('RELEASE_NOT_FOUND', 'That release does not exist.', 404)
      return summary(await release({ kind: 'revert', overrides: target.overrides, expectedSequence, actor, text: 'Reverted to release ' + sequence, revertedTo: sequence }))
    })
  }

  const listReleases = () => state.releases.map(summary).reverse()
  const getRelease = sequence => {
    const found = state.releases.find(row => row.sequence === sequence)
    if (!found) throw new LibraryPublishError('RELEASE_NOT_FOUND', 'That release does not exist.', 404)
    return found
  }

  return { load, status, saveDraft, listDrafts, deleteDraft, publish, revert, listReleases, getRelease }
}

/** Every route is admin-only; requireAdmin already enforces same-origin for cookie sessions on mutations. */
export function registerLibraryPublishingRoutes(app, { requireAdmin, publisher } = {}) {
  const respond = handler => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      res.json({ ok: true, ...await handler(req) })
    } catch (error) {
      if (error instanceof LibraryPublishError) return res.status(error.status).json({ ok: false, code: error.code, error: error.message })
      res.status(500).json({ ok: false, code: 'LIBRARY_PUBLICATION_FAILED', error: 'The Library publication could not be processed.' })
    }
  }
  const base = '/api/library/publications'
  app.get(base, requireAdmin, respond(() => ({ status: publisher.status(), releases: publisher.listReleases() })))
  app.get(base + '/drafts', requireAdmin, respond(() => ({ drafts: publisher.listDrafts() })))
  app.post(base + '/drafts', requireAdmin, respond(req => publisher.saveDraft({ overrides: req.body?.overrides, note: req.body?.note }).then(draft => ({ draft }))))
  app.delete(base + '/drafts/:id', requireAdmin, respond(req => publisher.deleteDraft(req.params.id)))
  app.post(base + '/publish', requireAdmin, respond(req => publisher.publish({ draftId: req.body?.draftId, expectedSequence: req.body?.expectedSequence }).then(release => ({ release }))))
  app.post(base + '/revert', requireAdmin, respond(req => publisher.revert({ sequence: req.body?.sequence, expectedSequence: req.body?.expectedSequence }).then(release => ({ release }))))
  app.get(base + '/:sequence', requireAdmin, respond(req => ({ release: publisher.getRelease(Number(req.params.sequence)) })))
}
