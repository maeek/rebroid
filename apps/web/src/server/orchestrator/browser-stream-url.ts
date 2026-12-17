import { headers } from 'next/headers'
import 'server-only'
import { getOrchestratorBrowserWsUrl } from '@/server/orchestrator/config'

/**
 * The WebSocket URL a browser opens for an orchestrator stream. `path` follows `/api/v1`. Behind HTTPS the URL
 * uses the browser's own origin, so the edge routes it; otherwise it names the orchestrator's browser address.
 */
export const browserStreamUrl = async (path: string, query: URLSearchParams) => {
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
  return browserOrigin
    ? new URL(`/api/v1${path}?${query}`, browserOrigin.replace(/^https:/, 'wss:')).toString()
    : getOrchestratorBrowserWsUrl(`${path}?${query}`, { secure: isHttps })
}
