import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const sourceRoot = path.resolve(__dirname, '../../..')

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(entryPath)
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [entryPath] : []
  })

const importersOf = (pattern: RegExp) =>
  sourceFiles(sourceRoot)
    .filter(file => pattern.test(readFileSync(file, 'utf8')))
    .map(file => path.relative(sourceRoot, file))

describe('three.js and the page bundles', () => {
  it('is imported by the emblem scene and its models alone', () => {
    const emblem = /^shared\/ui\/screen-stage\/(emblem-scene\.ts|emblem\/)/
    expect(importersOf(/from 'three['/]/).filter(file => !emblem.test(file))).toEqual([])
    expect(importersOf(/from '[^']*\/emblem\/[^']+'/)).toEqual(['shared/ui/screen-stage/emblem-scene.ts'])
  })

  it('reaches the browser only once an emblem asks for it', () => {
    // Types leave nothing behind in a bundle.
    expect(importersOf(/^import (?!type).*['"/]emblem-scene['"]/m)).toEqual([])
    expect(importersOf(/import\('\.\/emblem-scene'\)/)).toEqual(['shared/ui/screen-stage/machine-emblem.tsx'])
  })
})
