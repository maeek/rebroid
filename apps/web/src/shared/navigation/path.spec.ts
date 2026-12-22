import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pagePath, withHash, withQuery } from './path'

describe('page addresses', () => {
  it('fills in and encodes the parameters', () => {
    expect(pagePath('/machines')).toBe('/machines')
    expect(pagePath('/machines/vm/[hostId]/[uuid]/console', { hostId: 'lab/1', uuid: 'a b' })).toBe(
      '/machines/vm/lab%2F1/a%20b/console'
    )
  })

  it('leaves empty values out of the query', () => {
    const runs = pagePath('/automations/runs')
    expect(withQuery(runs, { run: 'r&1', page: undefined, q: '' })).toBe('/automations/runs?run=r%261')
    expect(withQuery(runs, { run: null })).toBe('/automations/runs')
    expect(withQuery(runs, new URLSearchParams({ q: 'x' }))).toBe('/automations/runs?q=x')
  })

  it('points at a part of a page', () => {
    expect(withHash(pagePath('/admin/system/features'), 'feature.ai')).toBe('/admin/system/features#feature.ai')
  })

  it('are built from the registry, never written by hand', () => {
    const sourceRoot = join(__dirname, '../..')
    const written =
      /(?:\w*[hH]ref(?:=\{?|: )|\b(?:push|replace|redirect|prefetch)\()\s*['"`]\/(?!api\/|skeleton-contract-test|rebroid-mark)/
    const files = globSync('**/*.{ts,tsx}', { cwd: sourceRoot }).filter(file => !/\.(?:spec|e2e)\./.test(file))
    expect(files.filter(file => written.test(readFileSync(join(sourceRoot, file), 'utf8')))).toEqual([])
  })
})
