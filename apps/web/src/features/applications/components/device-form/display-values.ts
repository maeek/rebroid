import { getRedroidDisplayDimensionsFromArgs, redroidDisplayProfiles } from '@rebroid/core/android/redroid-runtime'

/** The display a form edits: a named profile, or `custom` with its own width, height and density. */
export type DeviceDisplayValues = {
  redroidDisplayProfileId: string
  redroidCustomDisplayWidth: string
  redroidCustomDisplayHeight: string
  redroidCustomDisplayDpi: string
}

type DeviceDisplayConfig = { width: number; height: number; dpi: number }

/** Each custom dimension: its label id (`applications.components.deviceForm.display.<id>`) and its field. */
export const customDisplayFields = [
  ['width', 'redroidCustomDisplayWidth'],
  ['height', 'redroidCustomDisplayHeight'],
  ['dpi', 'redroidCustomDisplayDpi']
] as const

export const parseCustomDisplayValue = (value: string) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

export const getCustomDisplayConfig = (values: DeviceDisplayValues): DeviceDisplayConfig | null => {
  const width = parseCustomDisplayValue(values.redroidCustomDisplayWidth)
  const height = parseCustomDisplayValue(values.redroidCustomDisplayHeight)
  const dpi = parseCustomDisplayValue(values.redroidCustomDisplayDpi)
  return width && height && dpi ? { width, height, dpi } : null
}

/** The width, height and density the values describe, or null while a custom size is incomplete. */
export const getDisplayConfig = (values: DeviceDisplayValues): DeviceDisplayConfig | null => {
  if (values.redroidDisplayProfileId === 'custom') return getCustomDisplayConfig(values)
  const profile = redroidDisplayProfiles.find(candidate => candidate.id === values.redroidDisplayProfileId)
  return profile ? { width: profile.width, height: profile.height, dpi: profile.dpi } : null
}

/** Reads the display from runtime arguments, naming the profile when one matches exactly. */
export const displayValuesFromArgs = (containerArgs: string | null | undefined): DeviceDisplayValues => {
  const { width, height, dpi } = getRedroidDisplayDimensionsFromArgs(containerArgs)
  const profile = redroidDisplayProfiles.find(
    candidate =>
      candidate.width === width && candidate.height === height && (dpi === undefined || candidate.dpi === dpi)
  )
  if (profile) {
    return {
      redroidDisplayProfileId: profile.id,
      redroidCustomDisplayWidth: '',
      redroidCustomDisplayHeight: '',
      redroidCustomDisplayDpi: ''
    }
  }
  return {
    redroidDisplayProfileId: 'custom',
    redroidCustomDisplayWidth: String(width),
    redroidCustomDisplayHeight: String(height),
    redroidCustomDisplayDpi: dpi === undefined ? '' : String(dpi)
  }
}

const displayArgPattern = /(^|\s)androidboot\.redroid_(?:width|height|dpi)=\S*/g

/** Replaces the width, height and density in runtime arguments and keeps every other argument as written. */
export const withDisplayArgs = (containerArgs: string, { width, height, dpi }: DeviceDisplayConfig) => {
  const rest = containerArgs.replace(displayArgPattern, '').trim()
  return [
    `androidboot.redroid_width=${width}`,
    `androidboot.redroid_height=${height}`,
    `androidboot.redroid_dpi=${dpi}`,
    rest
  ]
    .filter(Boolean)
    .join(' ')
}
