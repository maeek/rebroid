import { cookies } from 'next/headers'
import 'server-only'
import { localeCookie, type Locale } from '@/i18n/locales'

const oneYearSeconds = 365 * 24 * 60 * 60

/** Remembers the language in this browser, so pre-auth screens such as the login page use it. */
export const writeLocaleCookie = async (locale: Locale) => {
  const requestCookies = await cookies()
  requestCookies.set(localeCookie, locale, { path: '/', sameSite: 'lax', httpOnly: true, maxAge: oneYearSeconds })
}
