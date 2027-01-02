import { remoteDesktopProtocols, type RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import { pagePath } from '@/shared/navigation/path'
import type { RemoteDesktop, RemoteDesktopTarget } from '@/shared/contracts/remote-desktops'

/** Every read of remote desktops is under this key. */
const remoteDesktopsQueryKey = ['remote-desktops'] as const
export const remoteDesktopListQueryKey = [...remoteDesktopsQueryKey, 'list'] as const

export const remoteDesktopHostsQueryKey = [...remoteDesktopsQueryKey, 'hosts'] as const

export const remoteDesktopQueryKey = (id: string) => [...remoteDesktopsQueryKey, 'one', id] as const

const remoteDesktopsBffPath = '/api/bff/remote-desktops'
export const remoteDesktopHostsBffPath = `${remoteDesktopsBffPath}/hosts`
export const remoteDesktopBffPath = (id: string) => `${remoteDesktopsBffPath}/${encodeURIComponent(id)}`

/** The sections of a remote desktop's page, in tab order. */
export const remoteDesktopViews = ['overview', 'files', 'diagnostics'] as const
export type RemoteDesktopView = (typeof remoteDesktopViews)[number]

/** The page of each section of a remote desktop. */
export const remoteDesktopPage = (view: RemoteDesktopView) =>
  view === 'overview' ? '/machines/remote/[id]' : (`/machines/remote/[id]/${view}` as const)

export const remoteDesktopHref = (id: string, view: RemoteDesktopView = 'overview') =>
  pagePath(remoteDesktopPage(view), { id })

/** The page that shows only its screen, and connects as it opens. */
export const remoteDesktopViewerHref = (id: string) => pagePath('/viewer/remote/[id]', { id })

const recentIdPrefix = 'remote:'

/** The id a remote desktop has among the recently opened machines. */
export const remoteDesktopRecentId = (id: string) => `${recentIdPrefix}${id}`

/** Reads such an id back, or null when it is not a remote desktop's. */
export const parseRemoteDesktopRecentId = (id: string) =>
  id.startsWith(recentIdPrefix) && id.length > recentIdPrefix.length ? id.slice(recentIdPrefix.length) : null

/** Whether this console knows the protocol. An orchestrator of a later release may name another one. */
export const isRemoteDesktopProtocol = (protocol: string): protocol is RemoteDesktopProtocol =>
  (remoteDesktopProtocols as readonly string[]).includes(protocol)

/** The names of the protocols are the same in every language. */
export const remoteDesktopProtocolNames: Record<RemoteDesktopProtocol, string> = { rdp: 'RDP', vnc: 'VNC', ssh: 'SSH' }

/** What a person types is for this computer. The same address from another agent is another one. */
export const remoteDesktopTarget = ({
  protocol,
  host,
  port,
  connectsFrom
}: Pick<RemoteDesktop, 'protocol' | 'host' | 'port' | 'connectsFrom'>): RemoteDesktopTarget => ({
  protocol,
  host,
  port,
  hostId: connectsFrom.hostId
})

/** Host and port as one text. An IPv6 address needs brackets, or its end reads as the port. */
export const remoteDesktopAddress = ({ host, port }: Pick<RemoteDesktop, 'host' | 'port'>) =>
  host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`
