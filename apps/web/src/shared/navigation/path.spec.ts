import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('page addresses', () => {
  it('are built from the registry, never written by hand', () => {
    const sourceRoot = join(__dirname, '../..')
    const written =
      /(?:\w*[hH]ref(?:=\{?|: )|\b(?:push|replace|redirect|prefetch)\()\s*['"`]\/(?!api\/|skeleton-contract-test|rebroid-mark)/
    const files = globSync('**/*.{ts,tsx}', { cwd: sourceRoot }).filter(file => !/\.(?:spec|e2e)\./.test(file))
    expect(files.filter(file => written.test(readFileSync(join(sourceRoot, file), 'utf8')))).toEqual([])
  })
})
