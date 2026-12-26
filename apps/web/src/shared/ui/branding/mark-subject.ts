import { isMachineIconKey, type MachineIconKey } from '@rebroid/core/machines/icons'

/** The tiles of the Rebroid mark that stand for a system. */
export const markTiles = ['android', 'linux', 'windows'] as const
export type MarkTile = (typeof markTiles)[number]

/** What the mark can turn into: one of its own tiles, or a glyph it has no tile for. */
export type MarkSubject = MarkTile | 'docker' | MachineIconKey

const distributions: ReadonlySet<string> = new Set<MachineIconKey>([
  'linux',
  'ubuntu',
  'debian',
  'fedora',
  'redhat',
  'arch',
  'opensuse'
])

export const isMarkTile = (subject: MarkSubject): subject is MarkTile =>
  (markTiles as readonly string[]).includes(subject)

/** Every Linux distribution is the penguin. As with the glyph, no icon or an unknown one is the desktop. */
export const markSubjectOf = (icon: string | null | undefined): MarkSubject => {
  if (icon && distributions.has(icon)) return 'linux'
  if (icon === 'docker') return icon
  return isMachineIconKey(icon) ? icon : 'desktop'
}
