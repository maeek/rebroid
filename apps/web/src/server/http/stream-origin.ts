import 'server-only'

/** Also keeps a forged Host header out of the Content-Security-Policy. */
const httpsOrigin = /^https:\/\/[a-z0-9.:[\]-]+$/i

const streamAuthority = (consoleUrl: URL) => {
  const host = process.env.REBROID_STREAM_HOST?.trim()
  if (!host) return `${consoleUrl.hostname}:${process.env.REBROID_STREAM_PORT?.trim() || '3444'}`
  return host.includes(':') || !consoleUrl.port ? host : `${host}:${consoleUrl.port}`
}

/**
 * The origin that shows container workspaces to a browser that opened Rebroid at `consoleOrigin`: the host name in
 * `REBROID_STREAM_HOST`, on the console's port unless it names another, or else the console's own host on
 * `REBROID_STREAM_PORT`. Null when there is none, as without HTTPS, and never the console's own origin.
 */
export const streamOrigin = (consoleOrigin: string | null) => {
  if (!consoleOrigin || !httpsOrigin.test(consoleOrigin)) return null
  const address = `https://${streamAuthority(new URL(consoleOrigin))}`
  const origin = httpsOrigin.test(address) ? URL.parse(address)?.origin : undefined
  return !origin || origin === new URL(consoleOrigin).origin ? null : origin
}
