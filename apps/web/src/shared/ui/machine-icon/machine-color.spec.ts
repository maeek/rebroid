import { machineColorKeys } from '@rebroid/core/machines/colors'
import { describe, expect, it } from 'vitest'
import { colorInks } from './machine-color'

/** The relative luminance WCAG defines, from the text of an HSL colour. */
const luminance = (color: string) => {
  const [hue, saturation, lightness] = (color.match(/-?[\d.]+/g) ?? []).map(Number)
  const chroma = (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100)
  const channel = (offset: number) => {
    const at = (offset + hue / 30) % 12
    const value = lightness / 100 - chroma * Math.max(-1, Math.min(at - 3, 9 - at, 1))
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4)
}

const contrast = (one: string, other: string) => {
  const [dark, light] = [luminance(one), luminance(other)].toSorted((a, b) => a - b)
  return (light + 0.05) / (dark + 0.05)
}

describe('machine colours', () => {
  it.each(machineColorKeys.map(color => ({ color })))('keeps the name of an agent in $color legible', ({ color }) => {
    const inks = colorInks(color)
    // A hovered or selected row of each theme, the hardest surface that a name stands on.
    expect(contrast(inks?.light ?? '', 'hsl(220,14%,90%)')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(inks?.dark ?? '', 'hsl(220,8%,18%)')).toBeGreaterThanOrEqual(4.5)
  })
})
