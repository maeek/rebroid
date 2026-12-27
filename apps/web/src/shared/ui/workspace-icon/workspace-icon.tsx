import type { ComponentType } from 'react'
import {
  IconAperture,
  IconApi,
  IconBookmarks,
  IconBooks,
  IconBrandArchLinux,
  IconBrandBlender,
  IconBrandChrome,
  IconBrandDebian,
  IconBrandDiscord,
  IconBrandFedora,
  IconBrandFirefox,
  IconBrandGithub,
  IconBrandSignal,
  IconBrandTelegram,
  IconBrandUbuntu,
  IconBrandVscode,
  IconBrush,
  IconColumns2,
  IconCpu,
  IconCube3dSphere,
  IconDeviceDesktop,
  IconDiamond,
  IconFileText,
  IconKey,
  IconMail,
  IconMountain,
  IconMovie,
  IconPaw,
  IconShield,
  IconTrafficCone,
  IconTransfer,
  IconVectorBezier2,
  IconWorld,
  IconWorldWww,
  IconYinYang
} from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { MachineTile } from '@/shared/ui/machine-icon/machine-tile'
import { isKnownImage } from './known-image'
import type { MachineColorSource } from '@/shared/ui/machine-icon/machine-color'
import type { WorkspaceImageId } from '@rebroid/core/contracts/container-workspace-values'

const glyphs: Record<
  WorkspaceImageId,
  ComponentType<{ className?: string; stroke?: number; 'aria-hidden'?: boolean }>
> = {
  firefox: IconBrandFirefox,
  browser: IconWorldWww,
  chrome: IconBrandChrome,
  brave: IconShield,
  librewolf: IconPaw,
  zen: IconYinYang,
  'ungoogled-chromium': IconWorld,
  desktop: IconBrandDebian,
  'ubuntu-kde': IconBrandUbuntu,
  'ubuntu-mate': IconBrandUbuntu,
  'fedora-xfce': IconBrandFedora,
  'arch-xfce': IconBrandArchLinux,
  'alpine-xfce': IconMountain,
  libreoffice: IconFileText,
  obsidian: IconDiamond,
  calibre: IconBooks,
  zotero: IconBookmarks,
  thunderbird: IconMail,
  telegram: IconBrandTelegram,
  signal: IconBrandSignal,
  webcord: IconBrandDiscord,
  gimp: IconBrush,
  inkscape: IconVectorBezier2,
  rawtherapee: IconAperture,
  blender: IconBrandBlender,
  kdenlive: IconMovie,
  vlc: IconTrafficCone,
  vscode: IconBrandVscode,
  vscodium: IconBrandVscode,
  'github-desktop': IconBrandGithub,
  yaak: IconApi,
  kicad: IconCpu,
  filezilla: IconTransfer,
  doublecommander: IconColumns2,
  keepassxc: IconKey,
  orcaslicer: IconCube3dSphere
}

/** The glyph of an app or desktop. An image this console does not know is drawn as a monitor. */
export const WorkspaceGlyph = ({
  imageId,
  className,
  stroke
}: {
  imageId: string
  className?: string
  stroke?: number
}) => {
  const Glyph = isKnownImage(imageId) ? glyphs[imageId] : IconDeviceDesktop
  return (
    <Glyph
      aria-hidden
      className={className}
      stroke={stroke}
    />
  )
}

/** The glyph on a tile in the colour of the container or template it stands for. */
export const WorkspaceIconTile = ({
  imageId,
  name,
  color,
  compact,
  className,
  glyphClassName
}: MachineColorSource & {
  imageId: string
  /** The small tile that sits in dense rows and the sidebar. */
  compact?: boolean
  className?: string
  glyphClassName?: string
}) => (
  <MachineTile
    name={name}
    color={color}
    className={cn(compact ? 'size-6' : 'size-10', className)}
  >
    <WorkspaceGlyph
      imageId={imageId}
      className={cn(compact ? 'size-4' : 'size-5.5', glyphClassName)}
    />
  </MachineTile>
)
