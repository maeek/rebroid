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

/** The glyph on an accent-tinted tile, as machines are drawn in lists. Decorative: the name sits beside it. */
export const MachineIconTile = ({
  icon,
  className,
  glyphClassName,
  compact
}: {
  icon: string | null | undefined
  className?: string
  glyphClassName?: string
  /** The small tile that sits in dense rows and the sidebar. */
  compact?: boolean
}) => (
  <span
    aria-hidden
    data-machine-icon={icon ?? 'desktop'}
    className={cn(
      'inline-flex shrink-0 items-center justify-center rounded-control',
      compact ? 'size-6 bg-accent text-accent-foreground' : 'size-8 bg-primary/12 text-primary',
      className
    )}
  >
    <MachineIconGlyph
      icon={icon}
      className={cn(compact ? 'size-4' : 'size-4.5', glyphClassName)}
    />
  </span>
)
