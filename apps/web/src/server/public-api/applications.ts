import { z } from 'zod'
import { getSanitizedAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'
import {
  submitCreateApplicationAction,
  updateApplicationAction,
  updateApkAction
} from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import {
  updateNetworkPolicyAction,
  applyNetworkPolicyAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { requestApplicationCloneAction } from '@/server/orchestrator/applications/actions/lifecycle/clone-actions'
import {
  deleteApplicationProfileAction,
  requestApplicationStartAction,
  requestApplicationStopAction,
  requestApplicationDeletionAction,
  recreateApplicationAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { getWebSettings } from '@/server/web-settings/store'
import { actionData, resource } from './operation'

const configuration = {
  name: z.string().trim().min(1).max(120),
  memoryLimitMb: z.number().int().positive(),
  cpuLimitCpus: z.number().positive(),
  inactivityTimeoutSeconds: z.number().int().min(-1)
}
const network = z.strictObject({
  networkPolicyEnabled: z.boolean().optional(),
  networkPolicyAllowCidrs: z.array(z.string().max(64)).max(1024).optional()
})
const create = z
  .strictObject(configuration)
  .partial()
  .extend({
    name: configuration.name,
    uploadedApkId: z.uuid().optional(),
    containerImage: z.string().max(512).optional(),
    ...network.shape
  })
const update = z
  .strictObject({
    ...configuration,
    memoryLimitMb: configuration.memoryLimitMb.nullable(),
    cpuLimitCpus: configuration.cpuLimitCpus.nullable()
  })
  .partial()
const profile = z
  .strictObject({
    profileMode: z.enum(['persistent', 'temporary']).optional(),
    profileName: z.string().min(1).max(64).optional()
  })
  .optional()
const idResponse = z.object({ id: z.string() })
const galleryRow = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  status: z.string(),
  lifecycleStage: z.string(),
  containerImage: z.string(),
  apkPackageName: z.string().nullable(),
  updatedAt: z.string(),
  ownerDisplayName: z.string().nullable()
})
const namedProfile = z.object({ mode: z.enum(['persistent', 'temporary']), name: z.string().nullable() })
const appView = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  status: z.object({ currentStatus: z.string(), lifecycleStage: z.string(), recreateRequired: z.boolean() }),
  runtime: z.object({
    image: z.string(),
    inactivityTimeoutSeconds: z.number(),
    resources: z.object({ memoryLimitMb: z.number().nullable(), cpuLimitCpus: z.number().nullable() })
  }),
  storage: z.object({
    profileMode: z.string(),
    profileName: z.string().nullable(),
    savedProfiles: z.array(namedProfile)
  }),
  network: z.object({
    policy: z.object({ enabled: z.boolean(), allowCidrs: z.array(z.string()), appliedAt: z.string().nullable() })
  }),
  apk: z.object({ packageName: z.string().nullable(), uploadedApkId: z.string().nullable() })
})
const power = z.object({ status: z.string(), lifecycleStage: z.string(), profile: namedProfile.optional() })
const apps = resource('apps:read', 'apps:write')

export const applicationOperations = [
  apps.get('/apps', 'List visible apps', { response: z.array(galleryRow) }, async ({ actor }) =>
    listApplicationGallery(actor)
  ),
  apps.get('/apps/{id}', 'Read app details', { response: appView }, async ({ params }) =>
    getSanitizedAccessibleApplication(params.id, 'api')
  ),
  apps.post('/apps', 'Create an app', { response: idResponse, body: create, status: 201 }, async (_, body) =>
    actionData(submitCreateApplicationAction(body))
  ),
  apps.patch('/apps/{id}', 'Update app settings', { response: appView, body: update }, async ({ params }, body) =>
    actionData(updateApplicationAction(params.id, body))
  ),
  apps.post(
    '/apps/{id}/start',
    'Start an app',
    { response: power, body: profile, status: 202 },
    async ({ params }, body) => actionData(requestApplicationStartAction(params.id, body))
  ),
  apps.post('/apps/{id}/stop', 'Stop an app', { response: power, status: 202 }, async ({ params }) =>
    actionData(requestApplicationStopAction(params.id))
  ),
  apps.post('/apps/{id}/recreate', 'Recreate an app', { response: idResponse, status: 202 }, async ({ params }) => {
    await actionData(recreateApplicationAction(params.id))
    return { id: params.id }
  }),
  apps.post('/apps/{id}/clone', 'Clone an app', { response: idResponse, status: 202 }, async ({ params }) =>
    actionData(requestApplicationCloneAction(params.id))
  ),
  apps.delete(
    '/apps/{id}',
    'Remove an app',
    {
      response: z.object({
        id: z.string(),
        deleted: z.boolean(),
        cleanupQueued: z.boolean(),
        removedData: z.boolean()
      }),
      status: 202
    },
    async ({ params }) =>
      actionData(requestApplicationDeletionAction(params.id, (await getWebSettings()).removeDataOnDelete))
  ),
  apps.delete(
    '/apps/{id}/profiles',
    'Delete a saved application profile',
    { response: idResponse, body: z.strictObject({ profileName: z.string().min(1).max(64) }) },
    async ({ params }, body) => {
      await actionData(deleteApplicationProfileAction(params.id, body.profileName))
      return { id: params.id }
    }
  ),
  apps.patch(
    '/apps/{id}/network-policy',
    'Update app network policy',
    { response: appView, body: network },
    async ({ params }, body) => actionData(updateNetworkPolicyAction(params.id, body))
  ),
  apps.post('/apps/{id}/network-policy/apply', 'Apply app network policy', { response: appView }, async ({ params }) =>
    actionData(applyNetworkPolicyAction(params.id))
  ),
  apps.post(
    '/apps/{id}/apk',
    'Install a saved APK',
    { response: appView, body: z.strictObject({ uploadedApkId: z.uuid() }) },
    async ({ params }, body) => actionData(updateApkAction(params.id, body.uploadedApkId))
  )
]
