import { pagePath } from '@/shared/navigation/path'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** Every read of remote desktops is under this key. */
const remoteDesktopsQueryKey = ['remote-desktops'] as const
export const remoteDesktopListQueryKey = [...remoteDesktopsQueryKey, 'list'] as const

export const remoteDesktopQueryKey = (id: string) => [...remoteDesktopsQueryKey, 'one', id] as const

const remoteDesktopsBffPath = '/api/bff/remote-desktops'
export const remoteDesktopBffPath = (id: string) => `${remoteDesktopsBffPath}/${encodeURIComponent(id)}`

export const remoteDesktopHref = (id: string) => pagePath('/machines/remote/[id]', { id })

/** The page that shows only its screen, and connects as it opens. */
export const remoteDesktopViewerHref = (id: string) => pagePath('/viewer/remote/[id]', { id })

const recentIdPrefix = 'remote:'

/** The id a remote desktop has among the recently opened machines. */
export const remoteDesktopRecentId = (id: string) => `${recentIdPrefix}${id}`

/** Reads such an id back, or null when it is not a remote desktop's. */
export const parseRemoteDesktopRecentId = (id: string) =>
  id.startsWith(recentIdPrefix) && id.length > recentIdPrefix.length ? id.slice(recentIdPrefix.length) : null

/** Host and port as one text. An IPv6 address needs brackets, or its end reads as the port. */
export const remoteDesktopAddress = ({ host, port }: Pick<RemoteDesktop, 'host' | 'port'>) =>
  host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`
