import { machineColorKeys } from '@rebroid/core/machines/colors'
import { describe, expect, it } from 'vitest'
import { colorInks, machineColors, type MachineColorSource } from './machine-color'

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

const colorsOf = (source: MachineColorSource) => {
  const colors = machineColors(source)
  if (!colors) throw new Error('no colours')
  return colors
}

/** The screen of the drawn monitor, on which the glyph takes the tile's colour. */
const monitorScreen = 'hsl(225deg,14.3%,5.5%)'

describe('machine colours', () => {
  it('measures contrast as WCAG does', () => {
    expect(contrast('hsl(0,0%,0%)', 'hsl(0,0%,100%)')).toBeCloseTo(21, 5)
    expect(contrast('hsl(0,100%,50%)', 'hsl(0,0%,100%)')).toBeCloseTo(3.998, 2)
    expect(contrast('hsl(240,100%,50%)', 'hsl(0,0%,100%)')).toBeCloseTo(8.59, 2)
  })

  it.each([
    ...machineColorKeys.map(color => ({ color })),
    // Every hue that the first letter, digit or sign of a name can give.
    ...Array.from({ length: 0x17f - 0x21 }, (_, index) => ({ name: String.fromCharCode(0x21 + index) })).filter(
      ({ name }) => name.trim()
    )
  ])('keeps the glyph legible on the tile and on a dark monitor for %o', source => {
    const { background, ink } = colorsOf(source)
    expect(contrast(background, ink)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(background, monitorScreen)).toBeGreaterThanOrEqual(4.5)
  })

  it('follows the first letter of the name until a colour is chosen', () => {
    const automatic = colorsOf({ name: 'web server' })
    expect(colorsOf({ name: ' Workstation', color: null })).toEqual(automatic)
    expect(colorsOf({ name: 'Database' })).not.toEqual(automatic)

    const chosen = colorsOf({ name: 'web server', color: 'teal' })
    expect(chosen).not.toEqual(automatic)
    expect(colorsOf({ name: 'Database', color: 'teal' })).toEqual(chosen)
  })

  it('reads a key that this release does not have as automatic', () => {
    expect(machineColors({ name: 'web', color: 'dropped-later' })).toEqual(machineColors({ name: 'web' }))
  })

  it('has no colour without a name', () => {
    expect(machineColors({})).toBeNull()
    expect(machineColors({ name: '  ', color: null })).toBeNull()
  })

  it('gives every key a colour of its own', () => {
    const backgrounds = machineColorKeys.map(color => colorsOf({ color }).background)
    expect(new Set(backgrounds).size).toBe(machineColorKeys.length)
  })

  it.each(machineColorKeys.map(color => ({ color })))('keeps the name of an agent in $color legible', ({ color }) => {
    const inks = colorInks(color)
    // A hovered or selected row of each theme, the hardest surface that a name stands on.
    expect(contrast(inks?.light ?? '', 'hsl(220,14%,90%)')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(inks?.dark ?? '', 'hsl(220,8%,18%)')).toBeGreaterThanOrEqual(4.5)
  })

  it('leaves the name of an agent without a known colour as it is', () => {
    expect(colorInks(null)).toBeNull()
    expect(colorInks('dropped-later')).toBeNull()
  })
})
