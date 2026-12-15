export const accentColorChangeEvent = 'rebroid-accent-color-change'

export const accentColorPresets = [
  { id: 'blue', swatch: '206 100% 48%' },
  { id: 'cyan', swatch: '190 95% 46%' },
  { id: 'green', swatch: '154 68% 42%' },
  { id: 'purple', swatch: '262 76% 58%' },
  { id: 'pink', swatch: '330 78% 56%' },
  { id: 'red', swatch: '0 74% 54%' },
  { id: 'amber', swatch: '34 94% 50%' }
] as const

export type AccentColor = (typeof accentColorPresets)[number]['id']

export const defaultAccentColor: AccentColor = 'green'

const accentColorIds = new Set<string>(accentColorPresets.map(preset => preset.id))

export const isAccentColor = (value: string | null | undefined): value is AccentColor =>
  typeof value === 'string' && accentColorIds.has(value)

export const getAccentColorDataAttribute = (accentColor: string | null | undefined) =>
  isAccentColor(accentColor) && accentColor !== defaultAccentColor ? accentColor : undefined
