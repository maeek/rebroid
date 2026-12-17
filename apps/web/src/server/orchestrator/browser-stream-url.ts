import { headers } from 'next/headers'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getOrchestratorBrowserWsUrl } from '@/server/orchestrator/config'

const hostPattern =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i

/** The first value of a forwarded header, kept only when it is a bare host with an optional port. */
const validHost = (value: string | null) => {
  const host = value?.split(',')[0]?.trim()
  return host && hostPattern.test(host) ? host : null
}

/** The origin a browser reaches Rebroid at, when the request shows it is behind HTTPS. */
const browserHttpsOrigin = async () => {
  const requestHeaders = await headers()
  const isHttps =
    requestHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ||
    requestHeaders.get('x-forwarded-ssl') === 'on' ||
    requestHeaders.get('origin')?.startsWith('https://') === true
  const forwardedHost = validHost(requestHeaders.get('x-forwarded-host')) ?? validHost(requestHeaders.get('host'))
  const origin = requestHeaders.get('origin')
  let browserOrigin: string | null = null
  if (origin?.startsWith('https://')) {
    try {
      browserOrigin = new URL(origin).origin
    } catch {
      browserOrigin = null
    }
  }
  if (!browserOrigin && isHttps && forwardedHost) browserOrigin = `https://${forwardedHost}`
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
  const { isHttps, browserOrigin, forwardedHost } = await browserHttpsOrigin()
  if (browserOrigin) return new URL(path, browserOrigin.replace(/^https:/, 'wss:')).toString()
  if (!forwardedHost || isHttps)
    throw new PublicActionError('The request names no usable host.', {
      code: 'validation',
      status: 400,
      messageKey: 'errors.virtualMachines.consoleOriginUnavailable'
    })
  return new URL(path, `ws://${forwardedHost}`).toString()
}
