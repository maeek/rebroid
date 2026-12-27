import type { ComponentType } from 'react'
import {
  IconBrandAndroid,
  IconBrandArchLinux,
  IconBrandDebian,
  IconBrandDocker,
  IconBrandFedora,
  IconBrandLinux,
  IconBrandRedhat,
  IconBrandUbuntu,
  IconBrandWindows,
  IconDeviceDesktop,
  IconFlame,
  IconLeaf,
  IconServer,
  IconTerminal2
} from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { MachineTile } from './machine-tile'
import type { MachineColorSource } from './machine-color'
import type { MachineIconKey } from '@rebroid/core/machines/icons'

/** The icons a record can have, and the one of containers, which nobody picks. */
export type MachineGlyphKey = MachineIconKey | 'docker'

const glyphs = {
  linux: IconBrandLinux,
  ubuntu: IconBrandUbuntu,
  debian: IconBrandDebian,
  fedora: IconBrandFedora,
  redhat: IconBrandRedhat,
  arch: IconBrandArchLinux,
  opensuse: IconLeaf,
  windows: IconBrandWindows,
  freebsd: IconFlame,
  android: IconBrandAndroid,
  server: IconServer,
  desktop: IconDeviceDesktop,
  terminal: IconTerminal2,
  docker: IconBrandDocker
} as const satisfies Record<MachineGlyphKey, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>>

/** The glyph for a machine record's icon key; no key (or one a later release dropped) reads as the desktop glyph. */
export const MachineIconGlyph = ({
  icon,
  className,
  stroke
}: {
  icon: string | null | undefined
  className?: string
  stroke?: number
}) => {
  const Glyph = icon && Object.hasOwn(glyphs, icon) ? glyphs[icon as MachineGlyphKey] : IconDeviceDesktop
  return (
    <Glyph
      aria-hidden
      className={className}
      stroke={stroke}
    />
  )
}

/** The glyph on a tile in the machine's own colour, as machines are drawn in lists. */
export const MachineIconTile = ({
  icon,
  name,
  color,
  className,
  glyphClassName,
  compact
}: MachineColorSource & {
  icon: string | null | undefined
  className?: string
  glyphClassName?: string
  /** The small tile that sits in dense rows and the sidebar. */
  compact?: boolean
}) => (
  <MachineTile
    name={name}
    color={color}
    icon={icon ?? 'desktop'}
    className={cn(compact ? 'size-6' : 'size-8', className)}
  >
    <MachineIconGlyph
      icon={icon}
      className={cn(compact ? 'size-4' : 'size-4.5', glyphClassName)}
    />
  </MachineTile>
)
