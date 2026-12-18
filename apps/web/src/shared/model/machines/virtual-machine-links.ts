/** The machine page of a virtual machine. */
export const virtualMachineHref = (hostId: string, uuid: string) =>
  `/machines/vm/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

/** The sections of a machine's page, in tab order. Activity is for administrators. */
export const virtualMachineViews = ['overview', 'console', 'xml', 'hardware', 'edit', 'activity'] as const

export type VirtualMachineView = (typeof virtualMachineViews)[number]

/** The sections with a route of their own below the machine page; the overview is the page, activity a query. */
export const virtualMachineSubpages = ['console', 'xml', 'hardware', 'edit'] as const

export const isVirtualMachineSubpage = (view: VirtualMachineView): view is (typeof virtualMachineSubpages)[number] =>
  (virtualMachineSubpages as readonly string[]).includes(view)

/** One section of the machine page. */
export const virtualMachineViewHref = (hostId: string, uuid: string, view: VirtualMachineView = 'overview') => {
  if (view === 'overview') return virtualMachineHref(hostId, uuid)
  if (isVirtualMachineSubpage(view)) return `${virtualMachineHref(hostId, uuid)}/${view}`
  return `${virtualMachineHref(hostId, uuid)}?view=${view}`
}

/** The full-page console of a machine, outside the shell. */
export const virtualMachineFullPageHref = (hostId: string, uuid: string) =>
  `/viewer/vm/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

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
