const fs = require('node:fs')
const path = require('node:path')

// Workspace packages export their TypeScript source under the `@rebroid/source` condition, which type checks,
// tests and lint resolve. Turbopack has no setting for extra export conditions, so the web app turns each
// package's source exports into `turbopack.resolveAlias` entries and compiles the source without a package build.
// Subpaths the exports map blocks get no alias; type checks and lint still reject imports of them.
const sourceCondition = '@rebroid/source'

const toAliasTarget = (appDir, file) => {
  const relative = path.relative(appDir, file).split(path.sep).join('/')
  return relative.startsWith('.') ? relative : `./${relative}`
}

const packageSourceAliases = (appDir, name) => {
  const packageDir = fs.realpathSync(path.join(appDir, 'node_modules', name))
  const { exports: exportsMap } = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
  if (!exportsMap || typeof exportsMap !== 'object') return []
  return Object.entries(exportsMap).flatMap(([subpath, entry]) => {
    const target = entry && typeof entry === 'object' ? entry[sourceCondition] : undefined
    if (typeof target !== 'string') return []
    const request = subpath === '.' ? name : `${name}${subpath.slice(1)}`
    return [[request, toAliasTarget(appDir, path.join(packageDir, target))]]
  })
}

/**
 * Source aliases for every `workspace:` runtime dependency of the app whose exports carry the source condition.
 * Dev dependencies serve tests, which resolve the condition themselves, and are absent from the image build.
 */
const workspaceSourceAliases = appDir => {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'))
  const workspacePackages = Object.entries(dependencies)
    .filter(([, version]) => String(version).startsWith('workspace:'))
    .map(([name]) => name)
  return Object.fromEntries(workspacePackages.flatMap(name => packageSourceAliases(appDir, name)))
}

module.exports = { workspaceSourceAliases }
