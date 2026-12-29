import { machineColorOf, type MachineColorKey } from '@rebroid/core/machines/colors'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'

/** Where the colour of a machine's icon comes from: the key a person chose, or else the name. */
export type MachineColorSource = {
  name?: string | null
  color?: string | null
}

type MachineColors = {
  /** The tile, and the glyph on a dark monitor. */
  background: string
  /** The glyph on the tile. */
  ink: string
}

/** Pale tiles with dark ink in every theme, like the automatic colours and the avatars of accounts. */
const tones: Record<MachineColorKey, { hue: number; saturation: number; lightness: number }> = {
  red: { hue: 0, saturation: 100, lightness: 84 },
  orange: { hue: 26, saturation: 100, lightness: 80 },
  amber: { hue: 45, saturation: 100, lightness: 78 },
  lime: { hue: 78, saturation: 85, lightness: 78 },
  green: { hue: 132, saturation: 65, lightness: 80 },
  teal: { hue: 170, saturation: 55, lightness: 75 },
  cyan: { hue: 190, saturation: 95, lightness: 83 },
  blue: { hue: 212, saturation: 100, lightness: 83 },
  indigo: { hue: 238, saturation: 100, lightness: 86 },
  violet: { hue: 270, saturation: 90, lightness: 86 },
  pink: { hue: 326, saturation: 90, lightness: 86 },
  slate: { hue: 215, saturation: 18, lightness: 81 }
}

/** A colour as text, which reads on every surface: dark in the light theme, light in the dark ones. */
export const colorInks = (color: string | null | undefined): { light: string; dark: string } | null => {
  const key = machineColorOf(color)
  if (!key) return null
  const { hue, saturation } = tones[key]
  const muted = Math.min(saturation, 75)
  // Yellow, green and cyan look lighter than the other hues of the same lightness.
  const light = hue > 40 && hue < 200 ? 23 : 30
  return { light: `hsl(${hue}deg,${muted}%,${light}%)`, dark: `hsl(${hue}deg,${muted}%,74%)` }
}

/** The colours of a machine's icon, or null without a name or a key to take them from. */
export const machineColors = ({ name, color }: MachineColorSource): MachineColors | null => {
  const key = machineColorOf(color)
  if (key) {
    const { hue, saturation, lightness } = tones[key]
    return {
      background: `hsl(${hue}deg,${saturation}%,${lightness}%)`,
      ink: `hsl(${hue}deg,${saturation}%,21%)`
    }
  }
  const text = name?.trim()
  return text ? { background: getHslColorFromCharCode(text), ink: getHslColorFromCharCodeForeground(text) } : null
}
