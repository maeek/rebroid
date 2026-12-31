import { pagePath, withHash } from '@/shared/navigation/path'

/** A machine in the web app's own API, below which each of its parts has a route. */
export const virtualMachineRoute = (hostId: string, uuid: string) =>
  `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

/** The machine page of a virtual machine. */
export const virtualMachineHref = (hostId: string, uuid: string) =>
  pagePath('/machines/vm/[hostId]/[uuid]', { hostId, uuid })

/** The sections of a machine's page, in tab order. Activity is for administrators. */
export const virtualMachineViews = [
  'overview',
  'files',
  'hardware',
  'health',
  'snapshots',
  'workflows',
  'recovery',
  'console',
  'activity',
  'xml'
] as const

export type VirtualMachineView = (typeof virtualMachineViews)[number]

/** The page of each section of a machine. */
export const virtualMachinePage = (view: VirtualMachineView) =>
  view === 'overview' ? '/machines/vm/[hostId]/[uuid]' : (`/machines/vm/[hostId]/[uuid]/${view}` as const)

/** One section of the machine page. */
export const virtualMachineViewHref = (hostId: string, uuid: string, view: VirtualMachineView = 'overview') =>
  pagePath(virtualMachinePage(view), { hostId, uuid })

/** The id of the list of linked connections on the Console tab. */
export const virtualMachineConnectionsId = 'connections'

/** The connections linked to a machine, on its Console tab. */
export const virtualMachineConnectionsHref = (hostId: string, uuid: string) =>
  withHash(virtualMachineViewHref(hostId, uuid, 'console'), virtualMachineConnectionsId)

/** The full-page console of a machine, outside the shell. */
export const virtualMachineFullPageHref = (hostId: string, uuid: string) =>
  pagePath('/viewer/vm/[hostId]/[uuid]', { hostId, uuid })

/**
 * The screen shape a virtual machine's tile takes, as the width and height `displaySize` carries. It matches the
 * desktop frame's ratio, so a recent machine reserves the room its monitor needs before it draws.
 */
export const virtualMachineTileSize = { width: 5, height: 4 } as const

const recentIdPrefix = 'vm:'

/**
 * The id a virtual machine has in the recent machines list, which stores one text id per visit. Devices use their
 * UUID, so the prefix keeps the two apart.
 */
export const virtualMachineRecentId = (hostId: string, uuid: string) => `${recentIdPrefix}${hostId}:${uuid}`

/** Whether a stored recent id names a virtual machine. */
export const isVirtualMachineRecentId = (id: string) => parseVirtualMachineRecentId(id) !== null

/** Reads a recent machines id back into its target, or null when it is not a virtual machine's. */
export const parseVirtualMachineRecentId = (id: string): { hostId: string; uuid: string } | null => {
  if (!id.startsWith(recentIdPrefix)) return null
  const rest = id.slice(recentIdPrefix.length)
  const split = rest.lastIndexOf(':')
  if (split <= 0 || split === rest.length - 1) return null
  return { hostId: rest.slice(0, split), uuid: rest.slice(split + 1) }
}
