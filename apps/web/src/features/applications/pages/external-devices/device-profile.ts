import { androidVersionLabel, oneUiVersionLabel } from './device-desktop-mode-verdict'
import type { ExternalDevice } from '@/shared/contracts/external-device'

type Profile = NonNullable<ExternalDevice['connection']['profile']>

const notYetReported = 'Not reported yet'

const capitalized = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

/** "Samsung SM-S931B", without repeating a manufacturer the model already names. */
export function deviceModelLabel({ manufacturer, model }: Pick<Profile, 'manufacturer' | 'model'>) {
  if (!model) return manufacturer ? capitalized(manufacturer) : 'Not reported'
  if (!manufacturer || model.toLowerCase().startsWith(manufacturer.toLowerCase())) return model
  return `${capitalized(manufacturer)} ${model}`
}

/** "17 (API 37) · One UI 9.0" on Samsung phones, "16 (API 36)" elsewhere. */
export function deviceSoftwareLabel(profile: Pick<Profile, 'androidRelease' | 'sdk' | 'oneUi'>) {
  const android = androidVersionLabel(profile)
  return profile.oneUi ? `${android} · One UI ${oneUiVersionLabel(profile.oneUi)}` : android
}

function screenLabel(size: ExternalDevice['connection']['displaySize'], reported: boolean) {
  if (size) return `${size.width} × ${size.height}`
  return reported ? 'Not reported' : notYetReported
}

const extraDisplayLabels: Record<NonNullable<Profile['extraDisplay']>, string> = {
  'samsung-dex': 'Samsung DeX',
  second: 'Second display'
}

/**
 * What the device reported the last time it was verified. The rows stay the
 * same before the first connection, so the panel keeps its shape.
 */
export function deviceProfileFields(connection: ExternalDevice['connection']) {
  const { profile, displaySize } = connection
  return [
    { label: 'Model', value: profile ? deviceModelLabel(profile) : notYetReported },
    { label: 'Android', value: profile ? deviceSoftwareLabel(profile) : notYetReported },
    { label: 'Screen', value: screenLabel(displaySize, profile !== undefined) },
    {
      label: 'Extra display',
      value: profile ? (profile.extraDisplay && extraDisplayLabels[profile.extraDisplay]) || 'None' : notYetReported
    }
  ]
}
