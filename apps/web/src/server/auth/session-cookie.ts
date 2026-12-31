import { cookies, headers } from 'next/headers'
import 'server-only'
import { accountPolicyLimits } from '@/shared/model/settings/account-policy'

/** The cookie outlives every allowed session lifetime: the stored session decides when it ends. */
const maxAge = accountPolicyLimits.sessionLifetimeDays.max * 24 * 60 * 60

/**
 * The browser accepts `__Host-` only from this very host over HTTPS, so no neighboring host can plant a session. Plain
 * HTTP exists in development and tests alone. The orchestrator and the display sidecar know both names too.
 */
const cookieOverHttps = '__Host-rebroid-session'
const cookieOverHttp = 'rebroid-session'

const isHttps = async () => (await headers()).get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https'

const attributes = (secure: boolean) =>
  ({
    path: '/',
    httpOnly: true,
    secure,
    // `strict` would leave it out when someone opens a link to Rebroid, or returns from another sign-in page.
    sameSite: 'lax'
  }) as const

export const readSessionCookie = async () => {
  const [jar, secure] = await Promise.all([cookies(), isHttps()])
  return jar.get(secure ? cookieOverHttps : cookieOverHttp)?.value
}

export const writeSessionCookie = async (token: string) => {
  const [jar, secure] = await Promise.all([cookies(), isHttps()])
  jar.set(secure ? cookieOverHttps : cookieOverHttp, token, { ...attributes(secure), maxAge })
}

export const clearSessionCookie = async () => {
  const [jar, secure] = await Promise.all([cookies(), isHttps()])
  jar.set(secure ? cookieOverHttps : cookieOverHttp, '', { ...attributes(secure), maxAge: 0 })
}
