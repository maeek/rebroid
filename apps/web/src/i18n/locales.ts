/** Locales the web UI ships in. English is the source language and the final fallback. */
export const locales = ['en', 'pl', 'zh'] as const

export type Locale = (typeof locales)[number]

export const sourceLocale: Locale = 'en'

/** Development-only pseudo-locale: English messages, stretched and accented to expose hard-coded or clipped text. */
export const pseudoLocale = 'en-XA'

/** The last language used in this browser. Pre-auth screens read it; sign-in and language changes write it. */
export const localeCookie = 'rebroid-locale'

/** The browser's IANA time zone, so the server formats times the same way the client does. */
export const timeZoneCookie = 'rebroid-time-zone'

/** Where a user's stored language came from: the instance default, or the user's own choice. */
export const localeSources = ['default', 'user'] as const

export type LocaleSource = (typeof localeSources)[number]

/** A supported locale, or English for anything else. */
export const supportedLocaleOr = (value: unknown, fallback: Locale = sourceLocale): Locale =>
  isSupportedLocale(value) ? value : fallback

export const isSupportedLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (locales as readonly string[]).includes(value)

/** Each language named in itself, so people find theirs whatever language the page is in. Never translated. */
export const localeNames: Record<Locale, string> = {
  en: 'English',
  pl: 'Polski',
  zh: '中文'
}
