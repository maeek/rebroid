import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const sourceRoot = join(__dirname, '../../..')
const ignoredDirectories = new Set(['graphify-out', 'node_modules'])

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap(entry => {
    if (ignoredDirectories.has(entry)) return []
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(path) && !/\.spec\.tsx?$/.test(path) ? [path] : []
  })

const violations = (pattern: RegExp) =>
  sourceFiles(sourceRoot).flatMap(file => {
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
