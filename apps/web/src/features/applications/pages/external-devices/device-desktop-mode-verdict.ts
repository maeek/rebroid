import type { NoticeTone } from '@/components/ui/notice'
import type { ExternalDeviceDesktopMode } from '@/shared/contracts/external-device'

export type DesktopModeVerdict = { tone: NoticeTone; title: string; description: string }

const notStored = (title: string, feature: string, foundByBroker: boolean): DesktopModeVerdict => ({
  tone: 'warning',
  title: `${title} is supported but not offered yet`,
  description: foundByBroker
    ? `The device broker found ${feature}, but this console did not store it. ` +
      'Update the orchestrator, then disconnect and connect the device again.'
    : `This connection was verified before ${feature} was checked. ` +
      'Disconnect and connect the device again to offer it on the live screen.'
})

/**
 * Says which extra display the live screen offers for this connection, and if
 * none, what to change. The device check runs now; the connection keeps what
 * was found when it was verified, so the two can differ after an update.
 */
export function desktopModeVerdict(report: ExternalDeviceDesktopMode): DesktopModeVerdict {
  if (report.desktopMode) {
    if (report.recordedDesktopMode)
      return {
        tone: 'success',
        title: 'DeX is available',
        description: 'Open the live screen and choose DeX desktop.'
      }
    return notStored('DeX', 'DeX', report.attachmentDesktopMode !== null)
  }
  if (report.virtualDisplays) {
    if (report.recordedVirtualDisplays)
      return {
        tone: 'success',
        title: 'A second display is available',
        description: ['Choose Second display above the live screen.', report.reason].filter(Boolean).join(' ')
      }
    return notStored('A second display', 'a second display', report.attachmentVirtualDisplays)
  }
  return {
    tone: 'info',
    title: 'Only the phone screen is available',
    description: 'A second display needs Android 10 or later.'
  }
}

/** Samsung encodes One UI as major, minor and patch digits: 80500 is One UI 8.5. */
export function oneUiVersionLabel(value: string) {
  if (!value) return 'Not reported'
  if (!/^\d{5,6}$/.test(value)) return value
  const version = Number(value)
  return `${Math.floor(version / 10_000)}.${Math.floor((version % 10_000) / 100)}`
}

/** Reads Android's SDK level next to the marketing release, such as "16 (API 36)". */
export function androidVersionLabel(report: Pick<ExternalDeviceDesktopMode, 'androidRelease' | 'sdk'>) {
  if (!report.androidRelease && !report.sdk) return 'Not reported'
  if (!report.sdk) return report.androidRelease
  return report.androidRelease ? `${report.androidRelease} (API ${report.sdk})` : `API ${report.sdk}`
}
