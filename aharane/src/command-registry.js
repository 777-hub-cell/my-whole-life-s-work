import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { VALID_NAME, parseCommand } from '../lib/command/command-parser.js'
import { AUTHORIZATION_POLICY_VERSION, resolveExecutionAuthorization } from './authorization.js'

// Re-exported so existing importers keep working; the parser lives in its own
// module so authorization.js can use it without a circular import.
export { parseCommand }

async function commandFiles(rootPath, directoryPath = rootPath) {
  const entries = await readdir(directoryPath, { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('_')) continue
    const fullPath = directoryPath + sep + entry.name
    if (entry.isDirectory()) files.push(...await commandFiles(rootPath, fullPath))
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(fullPath)
  }
  return files
}

/** Cheap fingerprint of a command folder (names, sizes, mtimes) used to notice edits. */
export async function commandDirectorySignature(directoryUrl) {
  const directory = directoryUrl instanceof URL ? directoryUrl : new URL(directoryUrl, import.meta.url)
  const rootPath = fileURLToPath(directory)
  const parts = []
  for (const file of await commandFiles(rootPath).catch(() => [])) {
    const info = await stat(file).catch(() => null)
    if (info) parts.push(relative(rootPath, file) + ':' + info.size + ':' + info.mtimeMs)
  }
  return parts.join('|')
}

function withTimeout(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label + ' took longer than ' + ms / 1000 + ' s to load.')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function readCommandFile(file, relativePath, { cacheBust, importTimeoutMs }) {
  const url = pathToFileURL(file)
  // Reuse unchanged ESM instances and notice edits even in the same millisecond.
  const version = cacheBust ?? createHash('sha256').update(await readFile(file)).digest('hex')
  url.searchParams.set('v', String(version))
  const module = await withTimeout(import(url.href), importTimeoutMs, relativePath)
  const command = module.default
  if (!command || typeof command !== 'object') throw new Error('it has no default-exported command object')
  const name = String(command.name || '').trim().toLowerCase()
  if (!VALID_NAME.test(name)) throw new Error('it has a missing or invalid command name')
  if (typeof command.run !== 'function') throw new Error('it has no run() function')
  const aliases = (Array.isArray(command.aliases) ? command.aliases : []).map(value => String(value).trim().toLowerCase())
  for (const alias of aliases) if (!VALID_NAME.test(alias)) throw new Error('it has an invalid alias: ' + alias)
  return { version, command: { ...command, name, aliases } }
}

/**
 * Loads every command file in a folder. One bad file never stops the others: it is skipped and
 * reported in `errors`. When `previous` (the last registry) is supplied, a file that now fails to
 * load keeps running its last working version instead of disappearing. The only thing that
 * throws is an invalid `scope`.
 */
export async function loadCommandRegistry(directoryUrl, { scope, cacheBust, previous, importTimeoutMs = 10_000 } = {}) {
  if (!['private', 'public'].includes(scope)) throw new Error('Command registry scope must be private or public.')
  const directory = directoryUrl instanceof URL ? directoryUrl : new URL(directoryUrl, import.meta.url)
  const rootPath = fileURLToPath(directory)
  const commands = new Map(), canonical = [], sources = new Map(), errors = []

  let files = []
  try { files = await commandFiles(rootPath) } catch (error) {
    if (error?.code !== 'ENOENT') {
      // The folder cannot be listed right now: keep whatever was working.
      const failure = { file: '(folder)', error: String(error?.message || error).slice(0, 500), usingPrevious: Boolean(previous) }
      if (previous) return { ...previous, errors: [failure] }
      errors.push(failure)
    }
  }

  const register = command => {
    const names = [command.name, ...command.aliases]
    if (new Set(names).size !== names.length) throw new Error('command ' + command.name + ' repeats a name or alias')
    for (const name of names) if (commands.has(name)) throw new Error('duplicate ' + scope + ' command or alias: ' + name)
    for (const name of names) commands.set(name, command)
    canonical.push(command)
  }

  for (const file of files) {
    const relativePath = relative(rootPath, file)
    try {
      const entry = await readCommandFile(file, relativePath, { cacheBust, importTimeoutMs })
      entry.command.scope = scope
      register(entry.command)
      sources.set(relativePath, entry)
    } catch (error) {
      const failure = { file: relativePath, error: String(error?.message || error).slice(0, 500), usingPrevious: false }
      const old = previous?.sources?.get(relativePath)
      if (old) {
        try { register(old.command); sources.set(relativePath, old); failure.usingPrevious = true } catch { /* name now taken: skip */ }
      }
      errors.push(failure)
    }
  }

  return { scope, commands, canonical, sources, errors }
}

/**
 * Registries are deliberately not interchangeable, and dispatch never trusts
 * caller-supplied privilege flags. Every run is authorised here by the one
 * canonical evaluator from the verified `auth` proof:
 * - private commands need verified Private Owner control (own self-chat);
 * - public commands need a direct, non-self public message;
 * - public ownerOnly commands additionally need the configured Public Owner.
 * Any `privateControl`/`isPublicOwner`/`isPrivateOwner` in `context` is
 * overwritten with the evaluator's result. Missing `auth` denies.
 */
export async function dispatchCommand({ registry, rawText, context = {}, prefix = '!', parsed = parseCommand(rawText, prefix), auth, onDenied } = {}) {
  if (!registry?.commands) return false
  if (!parsed) return false
  const command = registry.commands.get(parsed.name)
  if (!command) return false

  const resolved = resolveExecutionAuthorization(auth || {})
  let decision
  if (registry.scope === 'private') {
    decision = resolved.decisions.privateControl
  } else if (registry.scope === 'public') {
    decision = resolved.decisions.publicCommand
    if (decision.allow && command.ownerOnly === true) decision = resolved.decisions.publicOwner
  } else {
    return false
  }
  if (!decision.allow) {
    try { onDenied?.(decision, { command: command.name }) } catch { /* audit hook must never affect dispatch */ }
    return false
  }

  // `adminOnly` commands run for WhatsApp group admins (verified from the group's own member
  // list by the caller-supplied, message-bound helper) or the configured Public Owner.
  if (command.adminOnly === true && registry.scope === 'public' && !resolved.isPublicOwner) {
    const inGroup = context.isGroup === true
    const admin = inGroup && await Promise.resolve(context.senderIsGroupAdmin?.()).catch(() => false) === true
    if (!admin) {
      try { onDenied?.({ allow: false, reason: inGroup ? 'not-group-admin' : 'not-in-group', policyVersion: AUTHORIZATION_POLICY_VERSION }, { command: command.name }) } catch { /* audit hook must never affect dispatch */ }
      await context.reply?.(inGroup ? 'Only group admins can use this command.' : 'This command is for groups.')
      return true
    }
  }

  // A synchronous throw, a rejected promise and a command that never finishes are all contained:
  // the caller receives a rejection (or the abort reason) and the bot carries on.
  const run = Promise.resolve().then(() => command.run({
    ...context,
    sessionId: auth.sessionId,
    privateControl: resolved.privateControl,
    isPrivateOwner: resolved.privateControl,
    isPublicOwner: resolved.isPublicOwner,
    command,
    args: parsed.args,
    rawArgs: parsed.rawArgs,
    name: parsed.name,
    prefix,
    commandList: () => registry.canonical.slice(),
  }))
  run.catch(() => {}) // a late failure after an abort must not become an unhandled rejection
  const signal = context.signal
  if (!signal || typeof signal.addEventListener !== 'function') { await run; return true }
  await new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('Command was cancelled.'))
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    run.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
  return true
}
