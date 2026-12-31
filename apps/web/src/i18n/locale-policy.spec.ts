import { describe, expect, it } from 'vitest'
import { resolveRequestLocale } from './locale-policy'

describe('resolveRequestLocale', () => {
  it.each([
    [{ userLocale: 'pl', cookieLocale: 'en', instanceDefault: 'en' }, 'pl', 'a signed-in user wins'],
    [{ userLocale: undefined, cookieLocale: 'pl', instanceDefault: 'en' }, 'pl', 'then the cookie'],
    [{ userLocale: undefined, cookieLocale: undefined, instanceDefault: 'pl' }, 'pl', 'then the instance default'],
    [{}, 'en', 'then English'],
    [{ userLocale: 'xx', cookieLocale: 'pl', instanceDefault: 'en' }, 'pl', 'skips an unsupported user locale'],
    [{ cookieLocale: 'de', instanceDefault: 'pl' }, 'pl', 'skips an unsupported cookie'],
    [{ cookieLocale: 'de', instanceDefault: 'fr' }, 'en', 'skips an unsupported instance default']
  ])('%o → %s (%s)', (input, expected, _reason) => {
    expect(resolveRequestLocale(input)).toBe(expected)
  })
})
