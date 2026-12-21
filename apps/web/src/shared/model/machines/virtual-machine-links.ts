/** The machine page of a virtual machine. */
export const virtualMachineHref = (hostId: string, uuid: string) =>
  `/machines/vm/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

/** The sections of a machine's page, in tab order. Activity is for administrators. */
export const virtualMachineViews = [
  'overview',
  'devices',
  'health',
  'snapshots',
  'recovery',
  'console',
  'activity',
  'xml'
] as const

export type VirtualMachineView = (typeof virtualMachineViews)[number]

/** The sections with a route of their own below the machine page. */
const virtualMachineSubpages = ['console', 'xml', 'devices'] as const

/** The sections that share the overview's route and are named by its `?view=` query. */
const virtualMachineQueryViews = ['activity', 'snapshots', 'recovery', 'health'] as const

export type VirtualMachineQueryView = (typeof virtualMachineQueryViews)[number]

/** The section a `?view=` value names on the overview's route, if it names one that lives there. */
export const virtualMachineQueryView = (value: string | undefined): VirtualMachineQueryView | undefined =>
  virtualMachineQueryViews.find(view => view === value)

const isVirtualMachineSubpage = (view: VirtualMachineView): view is (typeof virtualMachineSubpages)[number] =>
  (virtualMachineSubpages as readonly string[]).includes(view)

const sectionHref = (base: string, view: VirtualMachineView) => {
  if (view === 'overview') return base
  if (isVirtualMachineSubpage(view)) return `${base}/${view}`
  return `${base}?view=${view}`
}

/** One section of the machine page. */
export const virtualMachineViewHref = (hostId: string, uuid: string, view: VirtualMachineView = 'overview') =>
  sectionHref(virtualMachineHref(hostId, uuid), view)

/** The administration page of a machine, which has the same sections as the machine page. */
export const rawVirtualMachineHref = (hostId: string, uuid: string) =>
  `/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

/** One section of a machine's administration page. */
export const rawVirtualMachineViewHref = (hostId: string, uuid: string, view: VirtualMachineView = 'overview') =>
  sectionHref(rawVirtualMachineHref(hostId, uuid), view)

/** The section an old `?view=` value or removed route stands for. */
export const legacyVirtualMachineView = (value: string | undefined): VirtualMachineView | undefined => {
  if (value === 'hardware' || value === 'edit' || value === 'settings') return 'devices'
  return virtualMachineViews.find(view => view === value)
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
