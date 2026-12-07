import test from 'node:test'
import assert from 'node:assert/strict'
import { createArchivePathStripper } from '../src/github-archive.js'

test('strips exactly one generated GitHub archive directory', () => {
  const strip = createArchivePathStripper(true)
  assert.equal(strip('aharane-a1b2c3d/'), '')
  assert.equal(strip('aharane-a1b2c3d/aharane-update.json'), 'aharane-update.json')
  assert.equal(strip('aharane-a1b2c3d/src/index.js'), 'src/index.js')
})

test('rejects mixed top-level repository directories', () => {
  const strip = createArchivePathStripper(true)
  assert.equal(strip('aharane-a1b2c3d/package.json'), 'package.json')
  assert.throws(() => strip('different-root/src/index.js'), /more than one top-level/)
})

test('rejects unsafe generated repository directory names', () => {
  const strip = createArchivePathStripper(true)
  assert.throws(() => strip('../package.json'), /unsafe repository folder/)
  assert.throws(() => strip('rootless-file'), /one repository folder/)
})

test('leaves ordinary update package paths unchanged by default', () => {
  const strip = createArchivePathStripper(false)
  assert.equal(strip('src/index.js'), 'src/index.js')
})

test('excludes repository-only Android and GitHub workflow directories from server releases', () => {
  const strip = createArchivePathStripper(true)
  assert.equal(strip('aharane-main/android/app/build.gradle.kts'), '')
  assert.equal(strip('aharane-main/.github/workflows/ci.yml'), '')
  assert.equal(strip('aharane-main/install-azure.sh'), '')
  assert.equal(strip('aharane-main/src/index.js'), 'src/index.js')
})

test('rejects path traversal even inside an excluded Android directory', () => {
  const strip = createArchivePathStripper(true)
  assert.throws(() => strip('aharane-main/android/../src/index.js'), /unsafe repository path/)
})

test('keeps the public demo key in the source repo but excludes it from server releases', () => {
  const strip = createArchivePathStripper(true)
  assert.equal(strip('aharane-main/examples/update-index/DEMO-PUBLIC-KEY.pem'), '')
})
