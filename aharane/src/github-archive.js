/**
 * GitHub source archives wrap the repository in one generated directory. This
 * helper removes exactly that one directory and omits repository-only content
 * that is intentionally not part of the server runtime release. Every path
 * returned to the update manager is still checked by normalizeUpdatePath().
 */
export function createArchivePathStripper(stripRootDirectory = false) {
  let archiveRoot = ''
  const ignoredDirectories = new Set(['android', '.github'])
  const ignoredRootFiles = new Set(['install-azure.sh', 'deploy-azure-ssh.sh'])
  // This is a public demo verification key used only by the example/test suite.
  // Keep it in the standalone source repository, but never copy it into a live bot release.
  const ignoredPaths = new Set(['examples/update-index/demo-public-key.pem'])
  return fileName => {
    if (!stripRootDirectory) return fileName
    if (typeof fileName !== 'string' || !fileName || fileName.includes('\\') || fileName.startsWith('/')) {
      throw new Error('The GitHub ZIP contains an invalid repository path.')
    }
    const slash = fileName.indexOf('/')
    if (slash <= 0) throw new Error('The GitHub ZIP must contain one repository folder at its root.')
    const root = fileName.slice(0, slash)
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(root) || root === '.' || root === '..') {
      throw new Error('The GitHub ZIP contains an unsafe repository folder name.')
    }
    if (archiveRoot && archiveRoot !== root) {
      throw new Error('The GitHub ZIP contains more than one top-level repository folder.')
    }
    archiveRoot = root
    const relative = fileName.slice(slash + 1)
    if (!relative) return '' // Generated repository root directory entry.
    const segments = relative.replace(/\/$/, '').split('/')
    if (segments.some(part => !part || part === '.' || part === '..' || /[\\\u0000-\u001f]/.test(part))) {
      throw new Error('The GitHub ZIP contains an unsafe repository path.')
    }
    const top = segments[0]
    if (ignoredDirectories.has(top.toLowerCase())) return ''
    if (ignoredRootFiles.has(relative.toLowerCase()) || ignoredPaths.has(relative.toLowerCase())) return ''
    return relative
  }
}
