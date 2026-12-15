/** Locales the web UI ships in. English is the source language and the final fallback. */
export const locales = ['en', 'pl'] as const

export type Locale = (typeof locales)[number]

export const sourceLocale: Locale = 'en'

/** Development-only pseudo-locale: English messages, stretched and accented to expose hard-coded or clipped text. */
export const pseudoLocale = 'en-XA'

/** The last language used in this browser. Pre-auth screens read it; sign-in and language changes write it. */
export const localeCookie = 'rebroid-locale'

/** The browser's IANA time zone, so the server formats times the same way the client does. */
export const timeZoneCookie = 'rebroid-time-zone'

export const isSupportedLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (locales as readonly string[]).includes(value)
