import { cookies } from 'next/headers'
import { getRequestConfig } from 'next-intl/server'
import { getServerAuthSession } from '@/server/auth/auth'
import { getWebSettings } from '@/server/web-settings/store'
import { formats } from './formats'
import { loadMessages } from './load-messages'
import { resolveRequestLocale } from './locale-policy'
import { localeCookie, pseudoLocale, timeZoneCookie } from './locales'
import { serverTimeZone, validTimeZone } from './time-zone'

/** The language, messages, time zone and named formats for each request. The language never comes from the URL. */
export default getRequestConfig(async () => {
  const requestCookies = await cookies()
  const cookieLocale = requestCookies.get(localeCookie)?.value
  const pseudo = process.env.NODE_ENV === 'development' && cookieLocale === pseudoLocale
  const [session, settings] = await Promise.all([getServerAuthSession(), getWebSettings()])
  const locale = resolveRequestLocale({
    userLocale: session?.user?.locale,
    cookieLocale,
    instanceDefault: settings.defaultLocale
  })

  return {
    locale,
    messages: loadMessages(locale, { pseudo }),
    timeZone: validTimeZone(requestCookies.get(timeZoneCookie)?.value) ?? serverTimeZone(),
    formats
  }
})
