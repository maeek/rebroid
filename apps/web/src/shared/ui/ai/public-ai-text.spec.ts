import { describe, expect, it } from 'vitest'
import { normalizePublicAiText } from './public-ai-text'

describe('public AI text', () => {
  it('normalizes JSON-like model text into markdown', () => {
    expect(
      normalizePublicAiText('{"Current screen":"Android home screen","Goal":"Enable system-wide dark mode"}')
    ).toBe('- **Current screen:** Android home screen\n- **Goal:** Enable system-wide dark mode')
    expect(normalizePublicAiText('{"Result":"Blocked"}\n{"Reason":"Settings path was not visible"}')).toBe(
      '- **Result:** Blocked\n\n- **Reason:** Settings path was not visible'
    )
  })

  it('normalizes recognized plan labels and leaves ordinary prose intact', () => {
    const plan = [
      'Current screen: Home screen with search bar',
      'Goal: Turn on dark mode theme',
      'Next moves: Locate Settings using typed tools'
    ].join('\n')

    expect(normalizePublicAiText(plan)).toBe(
      [
        '- **Current screen:** Home screen with search bar',
        '- **Goal:** Turn on dark mode theme',
        '- **Next moves:** Locate Settings using typed tools'
      ].join('\n')
    )
    expect(normalizePublicAiText('A normal assistant response.')).toBe('A normal assistant response.')
  })
})
