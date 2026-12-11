import {
  externalWirelessPairingStatuses,
  type ExternalWirelessPairingResult
} from '@rebroid/core/android/android-device'
import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  ExternalDevice,
  ExternalDeviceAvailability,
  ExternalDeviceDesktopMode,
  ExternalDeviceLogcat,
  ExternalDeviceScreenshot,
  ExternalDeviceTrustPolicy,
  ExternalTcpCheck,
  ExternalTcpPolicy,
  ExternalUsbCandidate,
  ExternalVerificationInstructions,
  ExternalViewerSession,
  ExternalViewerTarget
} from '@/shared/contracts/external-device'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export const externalDeviceSchema = contractObject<ExternalDevice>()({
  kind: z.literal('external'),
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string(),
  transport: z.enum(['usb', 'tcp']),
  connection: jsonObject,
  createdAt: z.string(),
  remembered: z.boolean(),
  rememberedUntil: z.string().nullable(),
  unattendedConnect: z.boolean()
})

export const externalDeviceAvailabilitySchema = contractObject<ExternalDeviceAvailability>()({
  enabled: z.boolean(),
  status: z.enum(['not_configured', 'feature_disabled', 'broker_unavailable', 'available']),
  usb: z.enum(['configured', 'not_configured', 'unavailable']).optional(),
  rememberDevices: z.boolean().optional()
})

export const externalUsbCandidateSchema = contractObject<ExternalUsbCandidate>()({
  candidateId: z.string(),
  label: z.string(),
  state: z.string()
})

export const externalTcpCheckSchema = contractObject<ExternalTcpCheck>()({
  status: z.enum(['reachable', 'not_allowed', 'network_blocked', 'refused', 'timed_out', 'unreachable'])
})

export const externalTcpPolicySchema = contractObject<ExternalTcpPolicy>()({
  revision: z.number(),
  endpoints: z.array(z.string())
})

export const externalDeviceTrustPolicySchema = contractObject<ExternalDeviceTrustPolicy>()({
  enabled: z.boolean(),
  days: z.literal([7, 30, 90, 365]).nullable()
})

export const externalVerificationInstructionsSchema = contractObject<ExternalVerificationInstructions>()({
  androidPromptObserved: z.boolean(),
  challenge: z.string().nullable(),
  fingerprint: z.string().nullable()
})

export const externalViewerTargetSchema = contractObject<ExternalViewerTarget>()({
  deviceId: z.string(),
  ownerUserId: z.string(),
  attachmentId: z.string()
})

export const externalViewerSessionSchema = contractObject<ExternalViewerSession>()({
  id: z.string(),
  viewerPath: z.string(),
  audioSupported: z.boolean(),
  display: z.enum(['phone', 'dex', 'second']),
  displaySize: jsonObject.optional()
})

export const externalDeviceScreenshotSchema = contractObject<ExternalDeviceScreenshot>()({
  pngBase64: z.string()
})

export const externalDeviceLogcatSchema = contractObject<ExternalDeviceLogcat>()({
  collectedAt: z.string(),
  output: z.string()
})

export const externalDeviceDesktopModeSchema = contractObject<ExternalDeviceDesktopMode>()({
  checkedAt: z.string(),
  manufacturer: z.string(),
  model: z.string(),
  androidRelease: z.string(),
  sdk: z.string(),
  oneUi: z.string(),
  dexPackages: z.array(z.string()),
  virtualDisplays: z.boolean(),
  desktopMode: z.literal('samsung-dex').nullable(),
  attachmentDesktopMode: z.literal('samsung-dex').nullable(),
  recordedDesktopMode: z.literal('samsung-dex').nullable(),
  attachmentVirtualDisplays: z.boolean(),
  recordedVirtualDisplays: z.boolean(),
  reason: z.string().nullable()
})

export const wirelessPairingResultSchema = contractObject<ExternalWirelessPairingResult>()({
  status: z.enum(externalWirelessPairingStatuses),
  pairingEndpoint: z.string().optional(),
  connectionEndpoint: z.string().optional()
})

export const forgottenExternalDeviceSchema = contractObject<OrchestratorApiSchemas['ForgottenExternalDeviceDto']>()({
  id: z.string()
})
