import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export const externalDeviceBffPath = '/api/bff/devices/external'
export type ExternalDevice = OrchestratorApiSchemas['ExternalAndroidDeviceDto']
export type ExternalDeviceAvailability = OrchestratorApiSchemas['ExternalDeviceAvailabilityDto']
export type ExternalUsbCandidate = OrchestratorApiSchemas['ExternalDeviceCandidateDto']
export type ExternalTcpCheck = OrchestratorApiSchemas['ExternalDeviceTcpCheckDto']
export type ExternalTcpPolicy = OrchestratorApiSchemas['ExternalTcpPolicyDto']
export type ExternalDeviceTrustPolicy = OrchestratorApiSchemas['ExternalDeviceTrustPolicyDto']
export type ExternalVerificationInstructions = OrchestratorApiSchemas['ExternalDeviceVerificationInstructionsDto']
export type ExternalViewerTarget = OrchestratorApiSchemas['ExternalViewerTargetDto']
export type ExternalViewerSession = OrchestratorApiSchemas['ExternalViewerSessionDto']
export const externalViewerDisplays = [
  'phone',
  'dex',
  'second'
] as const satisfies readonly ExternalViewerSession['display'][]
export type ExternalViewerDisplay = (typeof externalViewerDisplays)[number]
export type ExternalDeviceScreenshot = OrchestratorApiSchemas['ExternalViewerScreenshotDto']
export type ExternalDeviceLogcat = OrchestratorApiSchemas['ExternalViewerLogcatDto']
export type ExternalDeviceDesktopMode = OrchestratorApiSchemas['ExternalDesktopModeDto']

export type ExternalViewerGrant = {
  session: ExternalViewerSession
  canControl: boolean
  canClipboard: boolean
  canScreenshot: boolean
}
