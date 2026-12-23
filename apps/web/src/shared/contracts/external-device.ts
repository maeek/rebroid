import type { ExternalViewerSession } from '@rebroid/core/contracts/external-devices'

export type {
  ExternalAdbTcpPolicy as ExternalTcpPolicy,
  ExternalDeviceTrustPolicy
} from '@rebroid/core/android/android-device'
export type {
  ExternalDevice,
  ExternalDeviceAvailability,
  ExternalDeviceDesktopMode,
  ExternalDeviceLogcat,
  ExternalDeviceScreenshot,
  ExternalTcpCheck,
  ExternalUsbCandidate,
  ExternalVerificationInstructions,
  ExternalViewerSession,
  ExternalViewerTarget
} from '@rebroid/core/contracts/external-devices'

export const externalDeviceBffPath = '/api/bff/devices/external'

export type ExternalViewerGrant = {
  session: ExternalViewerSession
  canControl: boolean
  canClipboard: boolean
  canScreenshot: boolean
}
