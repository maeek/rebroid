import { externalDeviceTransports, externalDeviceVerificationProofs } from '@rebroid/core/android/android-device'
import { z } from 'zod'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { loadApkLibrary, mutateApkLibrary, readSelectableApks } from '@/server/orchestrator/applications/apk-library'
import { apkUploadLimits } from '@/server/orchestrator/applications/apk-upload-limits'
import {
  loadExternalDeviceInventory,
  registerExternalDevice,
  operateExternalDevice,
  listExternalUsbCandidates,
  checkExternalTcpEndpoint
} from '@/server/orchestrator/external-devices/operations'
import { requireFeature } from '@/server/orchestrator/features'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { resource } from './operation'

const name = z.string().trim().min(2).max(100)
const register = z.discriminatedUnion('transport', [
  z.strictObject({ name, transport: z.literal('usb'), candidateId: z.uuid() }),
  z.strictObject({ name, transport: z.literal('tcp'), endpoint: z.string().max(80) })
])
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['connect', 'disconnect', 'refresh', 'forget']) }),
  z.strictObject({ action: z.literal('verify'), attemptId: z.uuid(), proof: z.enum(externalDeviceVerificationProofs) }),
  z.strictObject({ action: z.literal('instructions'), attemptId: z.uuid() })
])
const device = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string(),
  kind: z.literal('external'),
  transport: z.enum(externalDeviceTransports),
  createdAt: z.string(),
  connection: z.object({
    state: z.string(),
    failure: z.string().nullable(),
    attemptId: z.string().nullable(),
    attachmentId: z.string().nullable(),
    observedAt: z.string().nullable()
  })
})
const verification = z.object({
  androidPromptObserved: z.boolean(),
  challenge: z.string().nullable(),
  fingerprint: z.string().nullable()
})
const apkChoice = z.object({
  id: z.string(),
  originalName: z.string(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number(),
  isShared: z.boolean()
})
const devices = resource('devices:read', 'devices:write')
const apks = resource('apks:read', 'apks:write')

export const deviceOperations = [
  devices.get(
    '/devices',
    'List external Android devices',
    { response: z.array(device) },
    async () => (await loadExternalDeviceInventory('api')).devices
  ),
  devices.get(
    '/devices/candidates',
    'Discover USB enrollment candidates',
    { response: z.array(z.object({ candidateId: z.string(), label: z.string(), state: z.string() })) },
    async () => {
      await requireFeature('feature.external-devices', 'api')
      return listExternalUsbCandidates()
    }
  ),
  devices.post(
    '/devices/check',
    'Check an external device endpoint',
    { response: z.object({ status: z.string() }), body: z.strictObject({ endpoint: z.string().max(80) }) },
    async (_, body) => {
      await requireFeature('feature.external-devices', 'api')
      return checkExternalTcpEndpoint(() => Promise.resolve(body))
    }
  ),
  devices.post(
    '/devices',
    'Enroll an external device',
    { response: device, body: register, status: 201 },
    async (_, body) => {
      await requireFeature('feature.external-devices', 'api')
      return registerExternalDevice(() => Promise.resolve(body))
    }
  ),
  devices.post(
    '/devices/{id}/operations',
    'Manage an external device connection',
    { response: z.union([device, verification, z.strictObject({ id: z.string() })]), body: command },
    async ({ params }, body) => operateExternalDevice(params.id, () => Promise.resolve(body))
  ),
  apks.post(
    '/apks/upload',
    'Upload an APK for installation',
    { multipart: true, status: 201, response: z.object({ id: z.string(), originalName: z.string() }) },
    async ({ actor, request }) => {
      assertPermission(actor.permissions, 'applications:upload-apk', 'APK upload permission is required.')
      const { maxBytes, personalUploadsPerWindow, rateLimitWindowMs, tooLargeMessage } = apkUploadLimits
      if (!consumeRateLimit('api-apk-upload:' + actor.ownerUserId, personalUploadsPerWindow, rateLimitWindowMs))
        throw new PublicActionError('Too many APK uploads.', { code: 'rate_limited', status: 429 })
      const upload = prepareStreamingMultipartUpload(request, {
        maxBytes,
        missingMessage: 'Send a multipart APK upload.',
        tooLargeMessage
      })
      return orchestratorApkUploadsClient.uploadApk(upload.body, actor.ownerUserId, upload.contentType, request.signal)
    }
  ),
  apks.get('/apks', 'List personal and shared APKs for installation', { response: z.array(apkChoice) }, async () =>
    readSelectableApks(null)
  ),
  apks.get(
    '/apk-library',
    'Review the APK library',
    {
      response: z.array(
        apkChoice.extend({
          sha256: z.string().nullable(),
          sizeBytes: z.number().nullable(),
          ownerUserIds: z.array(z.string()),
          uploads: z.number(),
          rules: z.array(z.object({ scope: z.string(), value: z.string(), reason: z.string() }))
        })
      )
    },
    async () => (await loadApkLibrary()).entries
  ),
  apks.post(
    '/apk-library/operations',
    'Block, unblock, or delete library APKs',
    {
      response: z.object({
        changed: z.array(z.string()),
        skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
        bytesFreed: z.number()
      }),
      body: z.strictObject({
        action: z.enum(['block', 'unblock', 'delete']),
        ids: z.array(z.string().min(1).max(300)).min(1).max(100),
        scope: z.enum(['sha256', 'package']).optional(),
        reason: z.string().max(500).optional()
      })
    },
    async (_, body) => mutateApkLibrary(() => Promise.resolve(body))
  )
]
