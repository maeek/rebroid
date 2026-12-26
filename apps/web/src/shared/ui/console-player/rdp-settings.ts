import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'
import type { RemoteDesktopEffects } from '@rebroid/core/contracts/remote-desktop-values'

/** The Windows input locale identifiers of the keyboard layouts. */
export const layoutIds: Record<VirtualMachineKeyboardLayout, number> = {
  us: 0x409,
  gb: 0x809,
  de: 0x407,
  fr: 0x40c,
  es: 0x40a,
  it: 0x410,
  pl: 0x415,
  se: 0x41d,
  'ch-de': 0x807
}

/** The flags of MS-RDPBCGR 2.2.1.11.1.1.1 that matter here. */
const noWallpaper = 0x1
const noFullWindowDrag = 0x2
const noMenuAnimations = 0x4
const noThemes = 0x8
const fontSmoothing = 0x80
const desktopComposition = 0x100

/** What each choice asks Windows for, beside the component's own default. */
export const effectFlags: Record<Exclude<RemoteDesktopEffects, 'standard'>, number> = {
  reduced: noWallpaper | noFullWindowDrag | noMenuAnimations | noThemes,
  full: fontSmoothing | desktopComposition
}
