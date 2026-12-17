/** The machine page of a virtual machine. */
export const virtualMachineHref = (hostId: string, uuid: string) =>
  `/machines/vm/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}`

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
