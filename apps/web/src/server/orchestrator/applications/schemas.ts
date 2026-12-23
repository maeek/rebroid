import { egressGatewayStateSchema } from '@rebroid/core/contracts/shared-answers'
import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type { ApkChoice, ApkLibraryEntry, ApkLibraryMutationResult } from '@/shared/contracts/apk-library'
import type {
  AndroidApplication,
  AndroidApplicationDetailState,
  AndroidApplicationSummary,
  AndroidEgressRoute,
  ApplicationCommandResult,
  ApplicationLog,
  ApplicationRuntimeFile,
  ApplicationRuntimeFileDownload,
  ApplicationRuntimeFileUpload,
  ApplicationScreenshot,
  ApplicationViewerControlResponse,
  DeleteAndroidApplicationResponse,
  DeleteApplicationRuntimeFileResult,
  DeviceEgressRouteResult,
  ScrcpySession,
  UploadedApk
} from '@/shared/contracts/application'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const operationsSchema = z.array(
  z.enum(['configure', 'clone', 'start', 'stop', 'recreate', 'remove', 'profiles', 'viewer', 'files', 'network-policy'])
)
const currentStatusSchema = z.enum(['provisioning', 'running', 'stopped', 'error', 'removing', 'removed'])
const lifecycleStageSchema = z.enum([
  'queued',
  'image_checking',
  'image_pulling',
  'volume_creating',
  'network_creating',
  'orchestrator_network_connecting',
  'container_creating',
  'container_starting',
  'android_booting',
  'apk_installing',
  'ready',
  'stopping',
  'stopped',
  'removing',
  'removed',
  'error'
])
const runtimeFileTypeSchema = z.enum(['file', 'directory'])

const androidApplicationStatusSchema = contractObject<OrchestratorApiSchemas['AndroidApplicationStatusResponseDto']>()({
  currentStatus: currentStatusSchema,
  lifecycleStage: lifecycleStageSchema,
  message: z.string().nullable(),
  detail: jsonObject.nullable(),
  progress: jsonObject.nullable(),
  recreateRequired: z.boolean(),
  lastScrcpyActivityAt: z.string().nullable(),
  lastStartedAt: z.string().nullable(),
  lastStoppedAt: z.string().nullable(),
  provisioningStartedAt: z.string().nullable(),
  provisioningCompletedAt: z.string().nullable()
})

const egressRouteSchema = contractObject<AndroidEgressRoute>()({
  gatewayId: z.string(),
  gatewayName: z.string(),
  state: egressGatewayStateSchema
})

export const androidApplicationSchema = contractObject<AndroidApplication>()({
  kind: z.literal('managed'),
  operations: operationsSchema,
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  status: androidApplicationStatusSchema,
  errors: jsonObject,
  runtime: jsonObject,
  storage: jsonObject,
  network: jsonObject,
  apk: jsonObject,
  egressRoute: egressRouteSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  detailRevision: z.string().optional(),
  ownerDisplayName: z.string().nullable().optional()
})

export const androidApplicationSummarySchema = contractObject<AndroidApplicationSummary>()({
  kind: z.literal('managed'),
  operations: operationsSchema,
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  currentStatus: currentStatusSchema,
  lifecycleStage: lifecycleStageSchema,
  detail: jsonObject.nullable(),
  apkPackageName: z.string().nullable(),
  egressRoute: egressRouteSchema.nullable().optional()
})

export const androidApplicationGalleryRowSchema = contractObject<
  OrchestratorApiSchemas['AndroidApplicationGalleryRowDto']
>()({
  kind: z.literal('managed'),
  operations: operationsSchema,
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  status: currentStatusSchema,
  lifecycleStage: lifecycleStageSchema,
  displaySize: jsonObject.nullable(),
  containerImage: z.string(),
  apkPackageName: z.string().nullable(),
  apkLabel: z.string().nullable().optional(),
  updatedAt: z.string(),
  egressRoute: egressRouteSchema.nullable().optional()
})

export const androidApplicationNavigationRowSchema = contractObject<
  OrchestratorApiSchemas['AndroidApplicationNavigationRowDto']
>()({
  kind: z.literal('managed'),
  operations: operationsSchema,
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  status: currentStatusSchema,
  lifecycleStage: lifecycleStageSchema,
  displaySize: jsonObject.nullable()
})

const androidApplicationDetailStateSchema = contractObject<AndroidApplicationDetailState>()({
  status: androidApplicationStatusSchema,
  errors: jsonObject,
  updatedAt: z.string()
})

export const androidApplicationDetailRefreshSchema = contractObject<
  OrchestratorApiSchemas['AndroidApplicationDetailRefreshDto']
>()({
  ownerUserId: z.string().nullable(),
  state: androidApplicationDetailStateSchema.nullable(),
  app: androidApplicationSchema.nullable()
})

export const androidDeviceViewerTargetSchema = contractObject<OrchestratorApiSchemas['AndroidDeviceViewerTargetDto']>()(
  {
    deviceId: z.string(),
    kind: z.literal('managed'),
    ownerUserId: z.string().nullable(),
    runtimeId: z.string().nullable()
  }
)

export const defaultImagePlayServicesSchema = contractObject<OrchestratorApiSchemas['DefaultImagePlayServicesDto']>()({
  image: z.string(),
  includesGooglePlay: z.boolean().nullable()
})

export const applicationCommandResultSchema = contractObject<ApplicationCommandResult>()({
  id: z.string(),
  name: z.string(),
  status: currentStatusSchema,
  lifecycleStage: lifecycleStageSchema,
  message: z.string().nullable(),
  operationId: z.string().optional(),
  networkPolicy: jsonObject.optional(),
  profile: jsonObject.optional(),
  apk: jsonObject.optional()
})

export const deviceEgressRouteSchema = contractObject<DeviceEgressRouteResult>()({
  egressRoute: egressRouteSchema.nullable(),
  networkPolicy: jsonObject.nullable()
})

export const deleteAndroidApplicationResponseSchema = contractObject<DeleteAndroidApplicationResponse>()({
  id: z.string(),
  deleted: z.boolean(),
  cleanupQueued: z.boolean(),
  removedData: z.boolean()
})

export const applicationLogSchema = contractObject<ApplicationLog>()({
  source: z.enum(['orchestrator', 'container', 'adb']),
  collectedAt: z.string(),
  output: z.string()
})

export const applicationRuntimeFileSchema = contractObject<ApplicationRuntimeFile>()({
  name: z.string(),
  path: z.string(),
  type: runtimeFileTypeSchema,
  sizeBytes: z.number().nullable(),
  itemCount: z.number().nullable(),
  modifiedAt: z.string().nullable()
})

export const applicationRuntimeFileDownloadSchema = contractObject<ApplicationRuntimeFileDownload>()({
  name: z.string(),
  mimeType: z.string(),
  dataUrl: z.string()
})

export const applicationRuntimeFileUploadSchema = contractObject<ApplicationRuntimeFileUpload>()({
  name: z.string(),
  path: z.string(),
  type: runtimeFileTypeSchema,
  sizeBytes: z.number().nullable(),
  itemCount: z.number().nullable(),
  modifiedAt: z.string().nullable(),
  uploaded: z.boolean()
})

export const deleteApplicationRuntimeFileSchema = contractObject<DeleteApplicationRuntimeFileResult>()({
  deleted: z.boolean(),
  path: z.string(),
  type: runtimeFileTypeSchema
})

export const applicationScreenshotSchema = contractObject<ApplicationScreenshot>()({
  mimeType: z.string(),
  dataUrl: z.string(),
  capturedAt: z.string()
})

export const applicationViewerControlResponseSchema = contractObject<ApplicationViewerControlResponse>()({
  command: z.enum([
    'back',
    'home',
    'recents',
    'power',
    'wake',
    'sleep',
    'volume-up',
    'volume-down',
    'mute',
    'rotate',
    'expand-settings',
    'collapse-panels'
  ]),
  executed: z.boolean(),
  message: z.string()
})

export const displaySessionSchema = contractObject<OrchestratorApiSchemas['DisplaySessionDto']>()({
  id: z.string(),
  appId: z.string().nullable().optional(),
  surfaceId: z.string(),
  surfaceKind: z.enum(['main', 'virtual']),
  displayName: z.string(),
  displayId: z.number().optional(),
  newDisplay: jsonObject.optional(),
  status: z.enum(['created', 'active', 'released', 'expired']),
  createdAt: z.string(),
  lastActivityAt: z.string(),
  expiresAt: z.string(),
  maxExpiresAt: z.string(),
  capabilities: z.array(z.string()),
  surface: jsonObject,
  surfaces: z.array(jsonObject),
  streamPath: z.string(),
  viewerPath: z.string(),
  webrtcOfferPath: z.string()
})

export const scrcpySessionSchema = contractObject<ScrcpySession>()({
  applicationId: z.string(),
  activityRuntimeKey: z.string().optional(),
  player: z.string(),
  viewerServiceConfigured: z.boolean(),
  viewerTargetConnected: z.boolean(),
  viewerMessage: z.string().nullable(),
  viewerError: z
    .object({
      code: z.enum(['sidecar_unavailable', 'adb_missing', 'adb_unreachable', 'unknown']),
      message: z.string(),
      retryable: z.boolean(),
      exitCode: z.number().nullable(),
      command: z.array(z.string()).nullable(),
      stdout: z.string().nullable(),
      stderr: z.string().nullable()
    })
    .nullable(),
  displaySession: displaySessionSchema.nullable()
})

export const uploadedApkSchema = contractObject<UploadedApk>()({
  id: z.string(),
  ownerUserId: z.string().nullable(),
  isShared: z.boolean(),
  originalName: z.string(),
  sha256: z.string(),
  sizeBytes: z.number(),
  extractedIconDataUrl: z.string().nullable(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable(),
  googlePlayServices: jsonObject,
  createdAt: z.string(),
  updatedAt: z.string()
})

export const apkChoiceSchema = contractObject<ApkChoice>()({
  id: z.string(),
  isShared: z.boolean(),
  originalName: z.string(),
  sha256: z.string(),
  sizeBytes: z.number(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable()
})

export const apkLibraryEntrySchema = contractObject<ApkLibraryEntry>()({
  id: z.string(),
  originalName: z.string(),
  displayName: z.string().nullable(),
  sha256: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  ownerUserIds: z.array(z.string()),
  isShared: z.boolean(),
  uploads: z.number(),
  apps: z.array(jsonObject),
  googlePlayServices: z.string().nullable(),
  inspectionEvidence: z.array(z.string()),
  rules: z.array(jsonObject)
})

export const apkLibraryMutationResultSchema = contractObject<ApkLibraryMutationResult>()({
  changed: z.array(z.string()),
  skipped: z.array(jsonObject),
  bytesFreed: z.number()
})

export const viewerActivitySchema = contractObject<{ id: string; lastScrcpyActivityAt: string }>()({
  id: z.string(),
  lastScrcpyActivityAt: z.string()
})

export const networkPolicyReconciliationSchema = contractObject<{ reconciled: number }>()({
  reconciled: z.number()
})
