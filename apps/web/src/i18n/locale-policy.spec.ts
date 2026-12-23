import { describe, expect, it } from 'vitest'
import { matchBrowserLocale, resolveRequestLocale, shouldSuggestLocale } from './locale-policy'
import { isSupportedLocale, locales } from './locales'

describe('isSupportedLocale', () => {
  it.each([
    ['en', true],
    ['pl', true],
    ['zh', true],
    ['de', false],
    ['pl-PL', false],
    ['', false],
    [undefined, false],
    [42, false]
  ])('%s → %s', (value, expected) => {
    expect(isSupportedLocale(value)).toBe(expected)
  })
})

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

describe('matchBrowserLocale', () => {
  it.each([
    [['pl-PL', 'en-US'], 'pl', 'treats a regional variant as its base language'],
    [['zh-CN', 'en-US'], 'zh', 'matches a Chinese browser to zh'],
    [['de-DE', 'pl', 'en'], 'pl', 'takes the first supported language in order'],
    [['en-GB', 'pl'], 'en', 'returns the current language when it comes first'],
    [['de', 'fr-FR'], undefined, 'ignores unsupported languages'],
    [[], undefined, 'handles an empty list'],
    [['not a tag', 'PL'], 'pl', 'skips malformed tags and ignores case']
  ])('%o → %s (%s)', (languages, expected, _reason) => {
    expect(matchBrowserLocale(languages, locales)).toBe(expected)
  })
})

describe('shouldSuggestLocale', () => {
  const eligible = {
    signedIn: true,
    inForcedPasswordChange: false,
    localeSource: 'default',
    currentLocale: 'en',
    browserMatch: 'pl',
    dismissed: false,
    onFullScreenPage: false
  } as const

  it('suggests a supported browser language that differs from a default the user never chose', () => {
    expect(shouldSuggestLocale(eligible)).toBe(true)
  })

  it.each([
    [{ signedIn: false }, 'signed out'],
    [{ inForcedPasswordChange: true }, 'during forced password change'],
    [{ localeSource: 'user' }, 'after the user chose a language'],
    [{ browserMatch: 'en' }, 'when the browser matches the current language'],
    [{ browserMatch: undefined }, 'when the browser offers no supported language'],
    [{ dismissed: true }, 'after it was dismissed in this browser'],
    [{ onFullScreenPage: true }, 'on a full-screen device page']
  ] as const)('does not suggest %o (%s)', (overrides, _reason) => {
    expect(shouldSuggestLocale({ ...eligible, ...overrides })).toBe(false)
  })
})
