import { contributionHealth } from './contribution-health'

const levels = ['ok', 'low', 'short'] as const

export type HostDiskHealth = {
  /** `low` below twice the minimum, `short` below it, when new work that fills the disk is refused. */
  level: (typeof levels)[number]
  freeBytes: number
  minimumBytes: number
}

/** The free space of the server's disk, or null when it is not known or the minimum is turned off. */
export const hostDiskHealth = (services: object | null | undefined): HostDiskHealth | null => {
  const { level: reported, freeBytes, minimumBytes } = contributionHealth(services, 'host-disk')?.details ?? {}
  const level = levels.find(known => known === reported)
  if (!level || typeof freeBytes !== 'number' || typeof minimumBytes !== 'number') return null
  return { level, freeBytes, minimumBytes }
}
