import { headers } from 'next/headers'
import 'server-only'
import { getOrchestratorBrowserWsUrl } from '@/server/orchestrator/config'

/** The origin a browser reaches Rebroid at, when the request shows it is behind HTTPS. */
const browserHttpsOrigin = async () => {
  const requestHeaders = await headers()
  const isHttps =
    requestHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ||
    requestHeaders.get('x-forwarded-ssl') === 'on' ||
    requestHeaders.get('origin')?.startsWith('https://') === true
  const forwardedHost = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host')
  const origin = requestHeaders.get('origin')
  let browserOrigin: string | null = null
  if (origin?.startsWith('https://')) browserOrigin = origin
  else if (isHttps && forwardedHost) browserOrigin = `https://${forwardedHost}`
  return { isHttps, browserOrigin, forwardedHost }
}

/**
 * The WebSocket URL a browser opens for an orchestrator stream. `path` follows `/api/v1`. Behind HTTPS the URL
 * uses the browser's own origin, so the edge routes it; otherwise it names the orchestrator's browser address.
 */
export const browserStreamUrl = async (path: string, query: URLSearchParams) => {
  const { isHttps, browserOrigin } = await browserHttpsOrigin()
  return browserOrigin
    ? new URL(`/api/v1${path}?${query}`, browserOrigin.replace(/^https:/, 'wss:')).toString()
    : getOrchestratorBrowserWsUrl(`${path}?${query}`, { secure: isHttps })
}

/**
 * The WebSocket URL of a path the edge hands to the orchestrator outside `/api/v1`, such as a console session. It
 * always uses the browser's own origin: `wss:` behind HTTPS, `ws:` on the plain HTTP origin of a local setup.
 */
export const browserOriginSocketUrl = async (path: string) => {
  const { browserOrigin, forwardedHost } = await browserHttpsOrigin()
  if (browserOrigin) return new URL(path, browserOrigin.replace(/^https:/, 'wss:')).toString()
  if (!forwardedHost) throw new Error('The request names no host.')
  return new URL(path, `ws://${forwardedHost}`).toString()
}
