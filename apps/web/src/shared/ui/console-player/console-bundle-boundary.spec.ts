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

describe('noVNC and the server bundle', () => {
  it('is imported by the console screen alone', () => {
    const importers = sourceFiles(sourceRoot).filter(file => readFileSync(file, 'utf8').includes('@novnc/novnc'))
    expect(importers.map(file => path.relative(sourceRoot, file))).toEqual([
      'shared/ui/console-player/console-screen.tsx'
    ])
  })

  it('reaches the page only through a client-only dynamic import', () => {
    const importers = sourceFiles(sourceRoot).filter(file =>
      /['"]\.\/console-screen['"]/.test(readFileSync(file, 'utf8'))
    )
    expect(importers.map(file => path.relative(sourceRoot, file))).toEqual([
      'shared/ui/console-player/console-player.tsx'
    ])
    const player = readFileSync(path.join(sourceRoot, 'shared/ui/console-player/console-player.tsx'), 'utf8')
    expect(player).toMatch(/dynamic\(\(\) => import\('\.\/console-screen'\), \{ ssr: false \}\)/)
    expect(player.match(/console-screen/g)).toHaveLength(2)
  })

  it('keeps the keyboard layout tables behind the same import', () => {
    const importersOf = (pattern: RegExp) =>
      sourceFiles(sourceRoot)
        .filter(file => pattern.test(readFileSync(file, 'utf8')))
        .map(file => path.relative(sourceRoot, file))
    expect(importersOf(/from '@rebroid\/rfb/).toSorted()).toEqual([
      'shared/ui/console-player/console-socket.test-support.ts',
      'shared/ui/console-player/console-text.ts'
    ])
    expect(importersOf(/['"]\.\/console-text['"]/)).toEqual(['shared/ui/console-player/console-screen.tsx'])
  })
})
