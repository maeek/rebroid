import type { NoticeTone } from '@/components/ui/notice'
import type { ExternalDeviceDesktopMode } from '@/shared/contracts/external-device'
import type { useTranslations } from 'next-intl'

export type ExternalDevicesTranslator = ReturnType<typeof useTranslations<'applications.externalDevices'>>

export type DesktopModeVerdict = { tone: NoticeTone; title: string; description: string }

const notStored = (t: ExternalDevicesTranslator, feature: 'dex' | 'second', foundByBroker: boolean) => ({
  tone: 'warning' as const,
  title: t(`verdict.notStoredTitle.${feature}`),
  description: foundByBroker ? t(`verdict.foundByBroker.${feature}`) : t(`verdict.verifiedBefore.${feature}`)
})

/**
 * Says which extra display the live screen offers for this connection, and if
 * none, what to change. The device check runs now; the connection keeps what
 * was found when it was verified, so the two can differ after an update.
 */
export function desktopModeVerdict(
  t: ExternalDevicesTranslator,
  report: ExternalDeviceDesktopMode
): DesktopModeVerdict {
  if (report.desktopMode) {
    if (report.recordedDesktopMode)
      return {
        tone: 'success',
        title: t('verdict.dexAvailable.title'),
        description: t('verdict.dexAvailable.description')
      }
    return notStored(t, 'dex', report.attachmentDesktopMode !== null)
  }
  if (report.virtualDisplays) {
    if (report.recordedVirtualDisplays)
      return {
        tone: 'success',
        title: t('verdict.secondAvailable.title'),
        // The reason comes from the device broker and is shown as received.
        description: [t('verdict.secondAvailable.description'), report.reason].filter(Boolean).join(' ')
      }
    return notStored(t, 'second', report.attachmentVirtualDisplays)
  }
  return {
    tone: 'info',
    title: t('verdict.phoneOnly.title'),
    description: t('verdict.phoneOnly.description')
  }
}

/** Samsung encodes One UI as major, minor and patch digits: 80500 is One UI 8.5. */
export function oneUiVersionLabel(t: ExternalDevicesTranslator, value: string) {
  if (!value) return t('profile.notReported')
  if (!/^\d{5,6}$/.test(value)) return value
  const version = Number(value)
  return `${Math.floor(version / 10_000)}.${Math.floor((version % 10_000) / 100)}`
}

/** Reads Android's SDK level next to the marketing release, such as "16 (API 36)". */
export function androidVersionLabel(
  t: ExternalDevicesTranslator,
  report: Pick<ExternalDeviceDesktopMode, 'androidRelease' | 'sdk'>
) {
  if (!report.androidRelease && !report.sdk) return t('profile.notReported')
  if (!report.sdk) return report.androidRelease
  return report.androidRelease
    ? t('profile.androidRelease', { release: report.androidRelease, sdk: report.sdk })
    : t('profile.apiLevel', { sdk: report.sdk })
}
