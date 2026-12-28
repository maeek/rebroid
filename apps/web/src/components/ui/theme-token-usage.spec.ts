import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sourceFiles } from '@/test/source-files'

describe('theme token usage', () => {
  it('does not reintroduce removed theme tokens or utilities', () => {
    // Everything but this file, which has to name them.
    const source = sourceFiles(/\.(css|scss|js|ts|tsx)$/)
      .filter(file => !file.endsWith('theme-token-usage.spec.ts'))
      .map(file => readFileSync(file, 'utf8'))
      .join('\n')
    const forbiddenPatterns = [
      /\b(?:bg|border|text|ring|outline|from|to|via|fill|stroke)-input(?:\b|\/|-)/,
      /(?:--|var\(--|color-)input\b/,
      /(?:--|var\(--|color-)layout(?:-border)?\b/,
      /(?:--|var\(--|color-)sidebar(?:-[a-z]+)*\b/,
      /control-boundary/,
      /(?:--|var\(--|color-)(?:card|popover|secondary|muted|destructive)(?:-[a-z]+)*\b/,
      /\b(?:bg|border|text|ring|outline|from|to|via|fill|stroke)-(?:card|popover|secondary|muted|destructive)(?:\b|\/|-)/,
      /\b(?:rounded|shadow)-(?:sm|md|lg|xl|2xl|3xl)\b/,
      /\bfont-(?:semibold|black)\b/
    ]

    for (const pattern of forbiddenPatterns) {
      expect(source).not.toMatch(pattern)
    }
  })
})
