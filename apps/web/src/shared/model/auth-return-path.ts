import { pagePath, withQuery } from '@/shared/navigation/path'
import type { Route } from 'next'

export const loginPath = pagePath('/login')
export const requiredPasswordChangePath = pagePath('/setup/password')
export const mfaSetupPath = pagePath('/setup/mfa')
/** What the initial administrator goes through once after the password, in this order. Nothing is saved before the last. */
export const backupSetupPath = pagePath('/setup/backup')
export const usageSetupPath = pagePath('/setup/usage')
export const settingsSetupPath = pagePath('/setup/settings')

export const isFirstSetupPath = (pathname: string) =>
  [backupSetupPath, usageSetupPath, settingsSetupPath].some(path => path === pathname)

// Only console pages are valid sign-in destinations. Public hooks, API routes and auth
// callbacks can carry credentials or have side effects when visited.
const consolePage = /^\/(?:account|admin|automations|help|machines|registry|viewer)(?:\/|$)/

export function safeReturnPath(value: string | null | undefined) {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\p{Cc}]/u.test(value)) return undefined
  const url = new URL(value, 'https://console.invalid')
  if (url.origin !== 'https://console.invalid') return undefined
  if (!consolePage.test(url.pathname) && url.pathname !== mfaSetupPath) return undefined
  if (url.searchParams.has('_rsc')) url.searchParams.delete('_rsc')
  return (url.pathname + url.search + url.hash) as Route
}

export const authPageHref = (page: Route, destination?: string | null) =>
  withQuery(page, { returnTo: safeReturnPath(destination) })
