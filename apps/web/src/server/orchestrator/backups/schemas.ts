import { z } from 'zod'
import {
  backupOptionsSchema,
  backupSkippedDeviceSchema,
  type BackupEstimate,
  type BackupEstimateDevice,
  type BackupJob,
  type BackupSetupEligibility,
  type RestorePreflight,
  type RestoreResult,
  type RestoreStatus
} from '@/shared/contracts/backups'
import { contractObject } from '../response-schema'

const deviceNotRestartedSchema = z.object({ deviceId: z.string(), name: z.string(), message: z.string() })

export const backupJobSchema = contractObject<BackupJob>()({
  id: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed', 'cancelled']),
  phase: z.enum([
    'awaiting_web_snapshot',
    'preparing',
    'stopping_devices',
    'databases',
    'apks',
    'volumes',
    'finalizing',
    'starting_devices',
    'done'
  ]),
  bytesWritten: z.number(),
  estimatedBytes: z.number().nullable(),
  fileName: z.string().nullable(),
  error: z.string().nullable(),
  options: backupOptionsSchema,
  skippedDevices: z.array(backupSkippedDeviceSchema),
  stoppedDeviceIds: z.array(z.string()),
  devicesNotRestarted: z.array(deviceNotRestartedSchema),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  ownerLabel: z.string()
})

const estimateDeviceSchema = contractObject<BackupEstimateDevice>()({
  id: z.string(),
  name: z.string(),
  status: z.enum(['provisioning', 'running', 'stopped', 'error', 'removing', 'removed']),
  included: z.boolean(),
  sizeBytes: z.number().nullable(),
  measuredAt: z.string().nullable()
})

export const backupEstimateSchema = contractObject<BackupEstimate>()({
  estimatedBytes: z.number(),
  freeBytes: z.number().nullable(),
  fits: z.boolean(),
  devices: z.array(estimateDeviceSchema)
})

const restoreRequesterSchema = z.object({ userId: z.string(), label: z.string() })
const namedDeviceSchema = z.looseObject({ id: z.string(), name: z.string() })
const restoreWarningsSchema = z.looseObject({
  apiTokens: z.number(),
  imagesToRebuild: z.array(z.looseObject({ deviceId: z.string(), name: z.string(), image: z.string() })),
  skippedDevices: z.array(backupSkippedDeviceSchema),
  reattachDevices: z.array(z.looseObject({ deviceId: z.string(), name: z.string() })),
  egressRoutes: z
    .array(
      z.looseObject({ deviceId: z.string(), name: z.string(), gatewayName: z.string(), containerName: z.string() })
    )
    .optional(),
  agentHosts: z.array(namedDeviceSchema).optional()
})

const restorePreflightReportSchema = z.looseObject({
  backup: z.looseObject({
    fileName: z.string(),
    createdAt: z.string(),
    rebroidVersion: z.string(),
    options: backupOptionsSchema,
    passphraseProtected: z.boolean()
  }),
  devices: z.array(namedDeviceSchema.extend({ dataIncluded: z.boolean() })),
  externalDevices: z.array(namedDeviceSchema),
  devicesOnlyHere: z.array(namedDeviceSchema.extend({ kind: z.enum(['managed', 'external']) })),
  runningDevices: z.array(
    namedDeviceSchema.extend({
      status: z.enum(['provisioning', 'running', 'stopped', 'error', 'removing', 'removed'])
    })
  ),
  space: z.looseObject({
    stagingBytes: z.number(),
    backupsFreeBytes: z.number().nullable(),
    restoredVolumeBytes: z.number(),
    currentDeviceDataBytes: z.number().nullable(),
    volumesFreeBytes: z.number().nullable(),
    apkBytes: z.number(),
    uploadsFreeBytes: z.number().nullable(),
    preRestoreCopyBytes: z.number().nullable(),
    fitsKeepingCurrentDeviceData: z.boolean(),
    fitsDiscardingCurrentDeviceData: z.boolean()
  }),
  warnings: restoreWarningsSchema
})

export const restorePreflightSchema = contractObject<RestorePreflight>()({
  id: z.string(),
  status: z.enum(['running', 'passed', 'failed']),
  fileName: z.string(),
  progress: z
    .object({
      phase: z.enum([
        'starting',
        'opening_secrets',
        'checking_compatibility',
        'verifying',
        'preparing_web',
        'preparing_orchestrator',
        'recording',
        'reporting'
      ]),
      bytesVerified: z.number(),
      totalBytes: z.number().nullable()
    })
    .optional(),
  error: z
    .looseObject({ code: z.string(), message: z.string(), details: z.record(z.string(), z.unknown()).optional() })
    .optional(),
  report: restorePreflightReportSchema.optional(),
  expiresAt: z.string().optional()
})

const restoreBlockerSchema = z.object({
  deviceId: z.string().nullable(),
  name: z.string().nullable(),
  message: z.string(),
  devicesNotRestarted: z.array(deviceNotRestartedSchema).optional()
})

export const restoreStatusSchema = contractObject<RestoreStatus>()({
  state: z.enum(['idle', 'preflight', 'quiescing', 'restarting']),
  blockedBy: restoreBlockerSchema.optional()
})

export const restoreRequestedSchema = z.looseObject({ state: z.literal('quiescing') })

export const restoreResultSchema = contractObject<RestoreResult>()({
  id: z.string(),
  status: z.enum(['succeeded', 'rolled_back', 'failed']),
  entryPoint: z.enum(['console', 'setup', 'cli']),
  requestedBy: restoreRequesterSchema.nullable(),
  startedAt: z.string(),
  completedAt: z.string(),
  backup: z.looseObject({ fileName: z.string(), createdAt: z.string(), rebroidVersion: z.string() }),
  preRestoreFolder: z.string().nullable(),
  preRestoreVolumes: z.array(z.string()),
  deviceDataRollbackAvailable: z.boolean(),
  warnings: restoreWarningsSchema.extend({ untrackedVolumes: z.array(z.string()) }),
  error: z.string().optional(),
  dismissedAt: z.string().optional()
})

export const backupSetupEligibilitySchema = contractObject<BackupSetupEligibility>()({
  empty: z.boolean(),
  reasons: z.array(z.string())
})
