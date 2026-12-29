/** The network mode of a container that has no networks of its own, so none can be added to it. */
export type ExclusiveNetworkMode = 'host' | 'none' | 'shared'

/** Tells such a mode from the one Docker answers. Null for a container that can join networks. */
export const exclusiveNetworkMode = (mode: string | null | undefined): ExclusiveNetworkMode | null => {
  if (mode === 'host' || mode === 'none') return mode
  return mode && /^(?:container|ns):/.test(mode) ? 'shared' : null
}
