import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { appSourceFiles } from '@/test/source-files'

describe('page layout contract', () => {
  const files = appSourceFiles().filter(file => file.endsWith('.tsx'))

  it('keeps responsive columns inside PageContent instead of changing its flex direction', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const pageContentTags = source.match(/<PageContent\b[\s\S]*?>/g) ?? []

      for (const tag of pageContentTags) {
        expect(tag, file).not.toMatch(/\b(?:sm|md|lg|xl|2xl):flex(?=\s|['"])/)
        expect(tag, file).not.toMatch(/\b(?:px-6|pb-16|max-sm:px-4)\b/)
      }
    }
  })

  it('uses explicit grid tracks instead of ambiguous fractional flex page columns', () => {
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\bflex-(?:2|3)\/5\b/)
    }
  })
})
