import type { ComponentType } from 'react'
import {
  IconBrandAndroid,
  IconBrandArchLinux,
  IconBrandDebian,
  IconBrandFedora,
  IconBrandLinux,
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

const glyphs = {
  linux: IconBrandLinux,
  ubuntu: IconBrandUbuntu,
  debian: IconBrandDebian,
  fedora: IconBrandFedora,
  arch: IconBrandArchLinux,
  opensuse: IconLeaf,
  windows: IconBrandWindows,
  freebsd: IconFlame,
  android: IconBrandAndroid,
  server: IconServer,
  desktop: IconDeviceDesktop,
  terminal: IconTerminal2
} as const satisfies Record<MachineIconKey, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>>

/** The glyph for a machine record's icon key; no key (or one a later release dropped) reads as the desktop glyph. */
export const MachineIconGlyph = ({ icon, className }: { icon: string | null | undefined; className?: string }) => {
  const Glyph = icon && Object.hasOwn(glyphs, icon) ? glyphs[icon as MachineIconKey] : IconDeviceDesktop
  return (
    <Glyph
      aria-hidden
      className={className}
    />
  )
}

/** The glyph on an accent-tinted tile, as machines are drawn in lists. Decorative: the name sits beside it. */
export const MachineIconTile = ({ icon, className }: { icon: string | null | undefined; className?: string }) => (
  <span
    aria-hidden
    className={cn(
      'inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-primary/12 text-primary',
      className
    )}
  >
    <MachineIconGlyph
      icon={icon}
      className='size-4.5'
    />
  </span>
)
