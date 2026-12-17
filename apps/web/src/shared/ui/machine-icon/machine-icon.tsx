import {
  IconBrandAndroid,
  IconBrandArchLinux,
  IconBrandDebian,
  IconBrandFedora,
  IconBrandLinux,
  IconBrandUbuntu,
  IconBrandWindows,
  IconCpu,
  IconDeviceDesktop,
  IconLeaf,
  IconServer,
  IconTerminal2,
  type Icon
} from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import type { MachineIconKey } from '@rebroid/core/machines/icons'

const glyphs: Record<MachineIconKey, Icon> = {
  linux: IconBrandLinux,
  ubuntu: IconBrandUbuntu,
  debian: IconBrandDebian,
  fedora: IconBrandFedora,
  arch: IconBrandArchLinux,
  opensuse: IconLeaf,
  windows: IconBrandWindows,
  freebsd: IconCpu,
  android: IconBrandAndroid,
  server: IconServer,
  desktop: IconDeviceDesktop,
  terminal: IconTerminal2
}

/** The glyph of a machine record's icon. No icon, or a key a later release dropped, draws the desktop. */
export function MachineGlyph({
  icon,
  className,
  stroke
}: {
  icon: string | null | undefined
  className?: string
  stroke?: number
}) {
  const Glyph = icon && Object.hasOwn(glyphs, icon) ? glyphs[icon as MachineIconKey] : IconDeviceDesktop
  return (
    <Glyph
      aria-hidden
      className={className}
      stroke={stroke}
    />
  )
}

/** A machine record's icon on an accent-tinted tile, the way virtual devices show their app icon. */
export function MachineIcon({
  icon,
  className,
  glyphClassName
}: {
  icon: string | null | undefined
  className?: string
  glyphClassName?: string
}) {
  return (
    <span
      aria-hidden='true'
      data-machine-icon={icon ?? 'desktop'}
      className={cn(
        'inline-grid size-6 shrink-0 place-items-center rounded-control bg-accent text-accent-foreground',
        className
      )}
    >
      <MachineGlyph
        icon={icon}
        className={cn('size-4', glyphClassName)}
      />
    </span>
  )
}
