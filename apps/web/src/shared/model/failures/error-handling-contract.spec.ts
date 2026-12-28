import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appSourceFiles, sourceRoot } from '@/test/source-files'

const violations = (pattern: RegExp) =>
  appSourceFiles().flatMap(file => {
    const source = readFileSync(file, 'utf8')
    return source
      .split('\n')
      .flatMap((line, index) => (pattern.test(line) ? [`${relative(sourceRoot, file)}:${index + 1}`] : []))
  })

describe('error handling contract', () => {
  it('classifies failures by code, never by matching message text', () => {
    expect(violations(/\.message\.(?:includes|startsWith|endsWith|match)\(|\.test\((?:error\.)?message\)/)).toEqual([])
  })

  it('keeps the support reference of a failure toast in its details disclosure', () => {
    expect(violations(/description:\s*getDisplayErrorMessage\(/)).toEqual([])
  })
})
