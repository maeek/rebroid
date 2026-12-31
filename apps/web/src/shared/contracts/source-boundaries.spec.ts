import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sourceFiles, sourceRoot } from '@/test/source-files'

const startsWith = (source: string, directive: 'use client' | 'use server') =>
  new RegExp(`^(?:\\s|//.*\\n|/\\*[\\s\\S]*?\\*/)*['"]${directive}['"]`).test(source)

const isServerActionModule = (specifier: string) => {
  const path = join(sourceRoot, specifier.slice(2))
  const file = [`${path}.ts`, `${path}.tsx`, join(path, 'index.ts')].find(existsSync)
  return file !== undefined && startsWith(readFileSync(file, 'utf8'), 'use server')
}

it('lets client modules import nothing of the server but Server Actions, and no types', () => {
  const violations = sourceFiles().flatMap(file => {
    const source = readFileSync(file, 'utf8')
    if (!startsWith(source, 'use client')) return []
    return [...source.matchAll(/^import\s([^;'"]*?)\sfrom\s+['"](@\/server\/[^'"]+)['"]/gm)]
      .filter(([, names, specifier]) => /\btype\b/.test(names!) || !isServerActionModule(specifier!))
      .map(([, , specifier]) => `${file}: ${specifier}`)
  })

  expect(violations).toEqual([])
})
