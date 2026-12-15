import { androidVersionLabel, oneUiVersionLabel, type ExternalDevicesTranslator } from './device-desktop-mode-verdict'
import type { ExternalDevice } from '@/shared/contracts/external-device'

type Profile = NonNullable<ExternalDevice['connection']['profile']>

const capitalized = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

/** "Samsung SM-S931B", without repeating a manufacturer the model already names. */
export function deviceModelLabel(
  t: ExternalDevicesTranslator,
  { manufacturer, model }: Pick<Profile, 'manufacturer' | 'model'>
) {
  if (!model) return manufacturer ? capitalized(manufacturer) : t('profile.notReported')
  if (!manufacturer || model.toLowerCase().startsWith(manufacturer.toLowerCase())) return model
  return `${capitalized(manufacturer)} ${model}`
}

/** "17 (API 37) · One UI 9.0" on Samsung phones, "16 (API 36)" elsewhere. */
function deviceSoftwareLabel(t: ExternalDevicesTranslator, profile: Pick<Profile, 'androidRelease' | 'sdk' | 'oneUi'>) {
  const android = androidVersionLabel(t, profile)
  return profile.oneUi ? t('profile.software', { android, oneUi: oneUiVersionLabel(t, profile.oneUi) }) : android
}

function screenLabel(
  t: ExternalDevicesTranslator,
  size: ExternalDevice['connection']['displaySize'],
  reported: boolean
) {
  if (size) return t('profile.screenSize', { width: size.width, height: size.height })
  return reported ? t('profile.notReported') : t('profile.notReportedYet')
}

/**
 * What the device reported the last time it was verified. The rows stay the
 * same before the first connection, so the panel keeps its shape.
 */
export function deviceProfileFields(t: ExternalDevicesTranslator, connection: ExternalDevice['connection']) {
  const { profile, displaySize } = connection
  const notYetReported = t('profile.notReportedYet')
  let extraDisplay = notYetReported
  if (profile)
    extraDisplay = profile.extraDisplay ? t(`profile.extraDisplays.${profile.extraDisplay}`) : t('profile.none')
  return [
    { label: t('profile.model'), value: profile ? deviceModelLabel(t, profile) : notYetReported },
    { label: t('profile.android'), value: profile ? deviceSoftwareLabel(t, profile) : notYetReported },
    { label: t('profile.screen'), value: screenLabel(t, displaySize, profile !== undefined) },
    { label: t('profile.extraDisplay'), value: extraDisplay }
  ]
}
