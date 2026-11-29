import { readFile } from 'node:fs/promises'
import { validateUpdateLockfile } from '../src/update-manager.js'
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const lockfile = JSON.parse(await readFile(process.argv[2] || new URL('../package-lock.json', import.meta.url), 'utf8'))
const result = validateUpdateLockfile(lockfile, packageJson)
console.log(JSON.stringify({ ok: true, packageName: result.packageName, version: result.version, lockfileVersion: result.lockfileVersion }))
