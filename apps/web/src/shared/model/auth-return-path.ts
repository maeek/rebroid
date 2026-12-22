export const requiredPasswordChangePath = '/account/required-password-change'
export const mfaSetupPath = '/account/mfa-setup'
export const usageSetupPath = '/account/usage-setup'

// Only console pages are valid sign-in destinations. Public hooks, API routes and auth
// callbacks can carry credentials or have side effects when visited. The roots of removed pages stay while
// `next.config.js` redirects them.
const consolePage =
  /^\/(?:admin|automations|help|machines|platform|preferences|registry|runtime|security|viewer|virtual-machines|apps|devices|system)(?:\/|$)/

export function safeReturnPath(value: string | null | undefined) {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\p{Cc}]/u.test(value)) return undefined
  const url = new URL(value, 'https://console.invalid')
  if (url.origin !== 'https://console.invalid') return undefined
  if (!consolePage.test(url.pathname) && url.pathname !== mfaSetupPath) return undefined
  if (url.searchParams.has('_rsc')) url.searchParams.delete('_rsc')
  return url.pathname + url.search + url.hash
}

export function authPageHref(page: '/login' | typeof requiredPasswordChangePath, destination?: string | null) {
  const returnTo = safeReturnPath(destination)
  return returnTo ? `${page}?${new URLSearchParams({ returnTo })}` : page
}
