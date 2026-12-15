import { isSupportedLocale, type Locale, sourceLocale } from './locales'

/** Where a user's stored language came from: the instance default, or the user's own choice. */
type LocaleSource = 'default' | 'user'

type RequestLocaleInput = {
  userLocale?: string | null
  cookieLocale?: string | null
  instanceDefault?: string | null
}

/** The language for a request: the signed-in user's, then the browser cookie, then the instance default, then English. */
export const resolveRequestLocale = ({ userLocale, cookieLocale, instanceDefault }: RequestLocaleInput): Locale =>
  [userLocale, cookieLocale, instanceDefault].find(isSupportedLocale) ?? sourceLocale

const baseLanguage = (tag: string) => {
  try {
    return new Intl.Locale(tag).language
  } catch {
    return undefined
  }
}

/** The first browser language whose base language is supported, such as `pl` for `pl-PL`. */
export const matchBrowserLocale = <L extends string>(
  browserLanguages: readonly string[],
  supported: readonly L[]
): L | undefined => {
  for (const tag of browserLanguages) {
    const language = baseLanguage(tag)
    const match = supported.find(locale => locale === language)
    if (match) return match
  }
  return undefined
}

type SuggestionInput = {
  signedIn: boolean
  inForcedPasswordChange: boolean
  localeSource: LocaleSource
  currentLocale: Locale
  browserMatch: Locale | undefined
  dismissed: boolean
  onFullScreenPage: boolean
}

/** Whether to offer, once, to switch to the browser's language. Never after the user chose a language. */
export const shouldSuggestLocale = ({
  signedIn,
  inForcedPasswordChange,
  localeSource,
  currentLocale,
  browserMatch,
  dismissed,
  onFullScreenPage
}: SuggestionInput): boolean =>
  signedIn &&
  !inForcedPasswordChange &&
  localeSource === 'default' &&
  browserMatch !== undefined &&
  browserMatch !== currentLocale &&
  !dismissed &&
  !onFullScreenPage
