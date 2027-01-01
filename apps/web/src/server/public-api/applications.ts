import { setTimeout as delay } from 'node:timers/promises'
import { switchAndroidDeviceProfileSchema } from '@rebroid/core/contracts/android-devices'
import { runtimeFileNameField, runtimeFilePathField, runtimeLogSchema } from '@rebroid/core/contracts/android-runtime'
import { egressGatewayIdField, networkPolicyFields } from '@rebroid/core/contracts/fields'
import { z } from 'zod'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import { createTransfer, transferAddress } from '@/server/mcp/transfers'
import { getSanitizedAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'
import {
  submitCreateApplicationAction,
  updateApplicationAction,
  updateApkAction
} from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { setEgressRouteAction } from '@/server/orchestrator/applications/actions/configuration/egress-route-actions'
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
import {
  createApplicationRuntimeDirectoryAction,
  deleteApplicationRuntimeFileAction,
  renameApplicationRuntimeFileAction
} from '@/server/orchestrator/applications/actions/runtime/file-actions'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { readApplicationLogs } from '@/server/orchestrator/applications/application-log-reads'
import { orchestratorAppRuntimeClient } from '@/server/orchestrator/applications/runtime-client'
import { assertCanTransferApplicationFiles } from '@/server/orchestrator/applications/runtime-file-access'
import { runtimeFilePath } from '@/server/orchestrator/applications/runtime-file-path'
import { readRuntimeImageChoices } from '@/server/orchestrator/applications/runtime-image-choices'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { linesToRead, logLinesQuery, newestText } from './log-lines'
import { actionData, besidesDeviceContent, besidesPlatform, resource, type OperationContext } from './operation'
import { deviceIsGone, deviceStops, newDeviceRuns, sameDeviceRuns } from './steps/follows'

const configuration = {
  name: z.string().trim().min(1).max(120),
  memoryLimitMb: z.number().int().positive(),
  cpuLimitCpus: z.number().positive(),
  inactivityTimeoutSeconds: z.number().int().min(-1)
}
// The core requests carry the name of a component that this API's document does not have, so take their fields only.
const network = z.strictObject(networkPolicyFields)
const create = z
  .strictObject(configuration)
  .partial()
  .extend({
    name: configuration.name,
    uploadedApkId: z.uuid().optional(),
    containerImage: z
      .string()
      .max(512)
      .optional()
      .describe('Left out for the default image. The others are in `/app-images`, which is `android.listImages`.'),
    ...networkPolicyFields
  })
const update = z
  .strictObject({
    ...configuration,
    memoryLimitMb: configuration.memoryLimitMb.nullable(),
    cpuLimitCpus: configuration.cpuLimitCpus.nullable()
  })
  .partial()
const profile = z.strictObject(switchAndroidDeviceProfileSchema.shape).optional()
const idResponse = z.object({ id: z.string() })
const galleryRow = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  status: z.string(),
  lifecycleStage: z.string(),
  containerImage: z.string(),
  displaySize: z.object({ width: z.number(), height: z.number() }).nullable().optional(),
  apkPackageName: z.string().nullable(),
  updatedAt: z.string(),
  ownerDisplayName: z.string().nullable()
})
const egressRoute = z
  .object({ gatewayId: z.string(), gatewayName: z.string(), state: z.string() })
  .nullable()
  .optional()
  .describe('The egress gateway that the device reaches the internet through, or null for none.')
const namedProfile = z.object({ mode: z.enum(['persistent', 'temporary']), name: z.string().nullable() })
const appView = z.object({
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  status: z.object({
    currentStatus: z.string(),
    lifecycleStage: z.string(),
    message: z.string().nullable().optional().describe('What it is doing, or why it failed.'),
    recreateRequired: z.boolean()
  }),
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
  egressRoute,
  apk: z.object({ packageName: z.string().nullable(), uploadedApkId: z.string().nullable() })
})
const power = z.object({ status: z.string(), lifecycleStage: z.string(), profile: namedProfile.optional() })
const logQuery = z.object({
  source: runtimeLogSchema.shape.source
    .default('adb')
    .describe(
      '`adb` is the log of Android and its apps, `container` the output of the container, `orchestrator` what Rebroid did.'
    ),
  ...logLinesQuery,
  level: z
    .enum(['info', 'warning', 'error'])
    .optional()
    .describe('Only lines of this level or a worse one. For the source `adb` only.')
})
const levelLetters = { info: 'IWEF', warning: 'WEF', error: 'EF' }
/** The level in a line such as `01-01 12:00:00.000  1234  1250 E AndroidRuntime: FATAL EXCEPTION`. */
const levelOfLine = (line: string) => /^\S+ \S+\s+\d+\s+\d+ ([VDIWEF]) /.exec(line)?.[1]
const sharedStorage = '/data/media/0'
const folder = runtimeFilePathField.describe('A folder in /data. Shared storage is ' + sharedStorage + '.')
const filesQuery = listPageQuery.extend({
  path: folder.default(sharedStorage),
  search: searchFilter('Part of the name.')
})
const appsQuery = z.object({
  search: searchFilter('Part of the name or of the package name of its APK.'),
  status: z.string().max(40).optional().describe('Such as `running`, `stopped` or `error`.')
})
const file = z.object({
  name: z.string(),
  path: z.string(),
  type: z.string(),
  sizeBytes: z.number().nullable(),
  itemCount: z.number().nullable(),
  modifiedAt: z.string().nullable()
})
const filePath = runtimeFilePathField.describe('The path of a file or folder, from the list.')

const apps = resource('apps:read', 'apps:write')

const stopPollMs = 1_000
/** Shorter than the time after which proxies give up on an answer. */
const longestStopMs = 40_000

/** The engine stops a device after the answer to the request. Waits for it, and fails when it did not stop. */
const waitForStop = async (id: string) => {
  const until = Date.now() + longestStopMs
  while (Date.now() < until) {
    await delay(stopPollMs)
    const { status } = await getSanitizedAccessibleApplication(id, 'api')
    if (status.lifecycleStage === 'stopping') continue
    if (status.currentStatus !== 'error') return
    throw new PublicActionError(status.message ?? 'The device did not stop.', { code: 'conflict', status: 409 })
  }
  throw new PublicActionError('The device is still stopping. Start it when its status is stopped.', {
    code: 'conflict',
    status: 409
  })
}

/** In this API an app is a whole device, which the names alone do not tell. */
const appIsDevice = 'An app is an Android device that Rebroid runs, together with the APK it was made for, if any.'

/** A new device starts at once, and it can come with a network policy that is not the one for new devices. */
const assertAssistantMayCreate = ({ actor }: OperationContext, body: Partial<z.output<typeof create>> = {}) => {
  assertAssistantMay(actor, 'android.power')
  const fields = Object.keys(networkPolicyFields) as (keyof typeof networkPolicyFields)[]
  if (fields.some(field => body[field] !== undefined)) assertAssistantMay(actor, 'android.network')
}

export const applicationOperations = [
  apps.get(
    '/apps',
    'List visible apps',
    {
      assistant: {
        rule: 'android.read',
        name: 'android.list',
        short: ['id', 'name', 'status', 'apkPackageName', 'ownerDisplayName']
      },
      description: appIsDevice + ' Connected phones are in `/devices`, which is `phone.list`.',
      query: appsQuery,
      response: z.array(galleryRow)
    },
    async ({ actor, url }) => {
      const { search, status } = parseRouteQuery(url, appsQuery, 'Invalid app filter.')
      return (await listApplicationGallery(actor)).filter(
        app => hasText(search, app.name, app.apkPackageName) && (!status || app.status === status)
      )
    }
  ),
  apps.get(
    '/app-images',
    'List images for a new app',
    {
      assistant: {
        rule: 'android.create',
        name: 'android.listImages',
        short: [
          'defaultImage.image',
          'canChooseImage',
          'images.image',
          'images.androidVersion',
          'images.includesGooglePlay'
        ]
      },
      description:
        'Only administrators get more than the default image. With `canChooseImage` the account can name another one that it knows.',
      response: z.object({
        defaultImage: z.object({ image: z.string(), includesGooglePlay: z.boolean().nullable() }),
        canChooseImage: z.boolean(),
        images: z.array(
          z.object({
            image: z.string().describe('The `containerImage` of a new app.'),
            androidVersion: z.string().nullable(),
            architecture: z.string().nullable(),
            includesGooglePlay: z.boolean().nullable().describe('Null when the image does not say.')
          })
        )
      })
    },
    () => readRuntimeImageChoices()
  ),
  apps.get(
    '/app-egress-gateways',
    'List egress gateways for apps',
    {
      assistant: {
        rule: 'android.network',
        name: 'android.listEgressGateways',
        workflow: { lists: { items: 'egress-gateway' } },
        short: ['id', 'name', 'state']
      },
      description: 'Empty while the feature Egress gateways is off.',
      besides: besidesPlatform,
      response: z.array(z.object({ id: z.string(), name: z.string(), state: z.string() }))
    },
    () => actionData(listEgressGatewayOptionsAction())
  ),
  apps.get(
    '/apps/{id}',
    'Read app details',
    {
      assistant: {
        rule: 'android.read',
        name: 'android.get',
        short: [
          'name',
          'status.currentStatus',
          'status.lifecycleStage',
          'status.recreateRequired',
          'runtime.image',
          'storage.profileMode',
          'storage.profileName',
          'storage.savedProfiles',
          'network.policy.enabled',
          'egressRoute.gatewayName',
          'egressRoute.state',
          'apk.packageName'
        ]
      },
      response: appView
    },
    async ({ params }) => getSanitizedAccessibleApplication(params.id, 'api')
  ),
  apps.post(
    '/apps',
    'Create an app',
    {
      assistant: {
        rule: 'android.create',
        name: 'android.create',
        workflow: {
          done: newDeviceRuns,
          creates: { output: 'machine', undo: { uses: 'rebroid.android.delete', field: 'machine', with: {} } }
        },
        description:
          'Assistants also need the rule `android.power`, because the device starts, and `android.network` to send a network policy.'
      },
      description: 'Creates an Android device and starts it. With `uploadedApkId` it installs that APK.',
      response: idResponse,
      body: create,
      status: 201
    },
    async (ctx, body) => {
      assertAssistantMayCreate(ctx, body)
      return actionData(submitCreateApplicationAction(body))
    }
  ),
  apps.patch(
    '/apps/{id}',
    'Update app settings',
    { assistant: { rule: 'android.update', name: 'android.update' }, response: appView, body: update },
    async ({ params }, body) => actionData(updateApplicationAction(params.id, body))
  ),
  apps.post(
    '/apps/{id}/start',
    'Start an app',
    {
      assistant: {
        rule: 'android.power',
        name: 'android.start',
        workflow: { done: sameDeviceRuns, heldMachine: 'again' },
        permissions: ['applications:start']
      },
      response: power,
      body: profile,
      status: 202
    },
    async ({ params }, body) => actionData(requestApplicationStartAction(params.id, body))
  ),
  apps.post(
    '/apps/{id}/stop',
    'Stop an app',
    {
      assistant: {
        rule: 'android.power',
        name: 'android.stop',
        workflow: { done: deviceStops, heldMachine: 'ends' },
        permissions: ['applications:stop']
      },
      response: power,
      status: 202
    },
    async ({ params }) => actionData(requestApplicationStopAction(params.id))
  ),
  apps.post(
    '/apps/{id}/restart',
    'Restart an app',
    {
      assistant: {
        rule: 'android.power',
        name: 'android.restart',
        workflow: { done: sameDeviceRuns, heldMachine: 'again' }
      },
      description: 'Waits up to 40 seconds for the device to stop, then starts it with the same profile.',
      response: power,
      status: 202
    },
    async ({ params, actor }) => {
      // Asked before the stop, which would otherwise leave a device that the account cannot start again.
      assertPermission(actor.permissions, 'applications:start', 'You do not have permission to start applications.')
      const { lifecycleStage } = await actionData(requestApplicationStopAction(params.id, { restart: true }))
      if (lifecycleStage === 'stopping') await waitForStop(params.id)
      return actionData(requestApplicationStartAction(params.id))
    }
  ),
  apps.post(
    '/apps/{id}/recreate',
    'Recreate an app',
    {
      assistant: {
        rule: 'android.delete',
        name: 'android.recreate',
        workflow: { done: sameDeviceRuns, heldMachine: 'again' },
        losesData: true,
        description: 'Assistants also need the rule `android.power`, because the device starts.'
      },
      response: idResponse,
      status: 202
    },
    async ({ params, actor }) => {
      assertAssistantMay(actor, 'android.power')
      await actionData(recreateApplicationAction(params.id))
      return { id: params.id }
    }
  ),
  apps.post(
    '/apps/{id}/clone',
    'Clone an app',
    {
      assistant: {
        rule: 'android.create',
        name: 'android.clone',
        workflow: {
          done: newDeviceRuns,
          creates: { output: 'machine', undo: { uses: 'rebroid.android.delete', field: 'machine', with: {} } }
        },
        description: 'Assistants also need the rule `android.power`, because the copy starts.'
      },
      description: 'The copy has the settings and the APK of the device, but not its data, and it starts.',
      response: idResponse,
      status: 202
    },
    async ctx => {
      assertAssistantMayCreate(ctx)
      return actionData(requestApplicationCloneAction(ctx.params.id))
    }
  ),
  apps.delete(
    '/apps/{id}',
    'Remove an app',
    {
      assistant: {
        rule: 'android.delete',
        name: 'android.delete',
        workflow: { done: deviceIsGone, heldMachine: 'ends' },
        losesData: true
      },
      response: z.object({
        id: z.string(),
        deleted: z.boolean(),
        cleanupQueued: z.boolean(),
        removedData: z.boolean()
      }),
      status: 202
    },
    async ({ params }) => actionData(requestApplicationDeletionAction(params.id))
  ),
  apps.delete(
    '/apps/{id}/profiles',
    'Delete a saved application profile',
    {
      assistant: { rule: 'android.delete', name: 'android.deleteProfile', losesData: true },
      response: idResponse,
      body: switchAndroidDeviceProfileSchema.pick({ profileName: true }).required()
    },
    async ({ params }, body) => {
      await actionData(deleteApplicationProfileAction(params.id, body.profileName))
      return { id: params.id }
    }
  ),
  apps.patch(
    '/apps/{id}/network-policy',
    'Update app network policy',
    { assistant: { rule: 'android.network', name: 'android.setNetworkPolicy' }, response: appView, body: network },
    async ({ params }, body) => actionData(updateNetworkPolicyAction(params.id, body))
  ),
  apps.post(
    '/apps/{id}/network-policy/apply',
    'Apply app network policy',
    {
      assistant: { rule: 'android.network', name: 'android.applyNetworkPolicy', workflow: { rare: true } },
      response: appView
    },
    async ({ params }) => actionData(applyNetworkPolicyAction(params.id))
  ),
  apps.patch(
    '/apps/{id}/egress-gateway',
    'Route an app through an egress gateway',
    {
      assistant: {
        rule: 'android.network',
        name: 'android.setEgressGateway',
        workflow: { twin: 'android.network.setEgressGateway' }
      },
      description: 'A running device switches at once, which ends its open connections.',
      besides: besidesPlatform,
      response: appView,
      body: z.strictObject({ gatewayId: egressGatewayIdField.nullable().describe('Null to go out directly.') })
    },
    async ({ params }, body) => actionData(setEgressRouteAction(params.id, body.gatewayId))
  ),
  apps.post(
    '/apps/{id}/apk',
    'Install a saved APK',
    {
      assistant: { rule: 'android.apps', name: 'android.installApk', workflow: { twin: 'android.installApk' } },
      response: appView,
      body: z.strictObject({ uploadedApkId: z.uuid() })
    },
    async ({ params }, body) => actionData(updateApkAction(params.id, body.uploadedApkId))
  ),
  apps.get(
    '/apps/{id}/log',
    'Read the log of an app',
    {
      assistant: {
        rule: 'android.readLog',
        name: 'android.getLog',
        workflow: { twin: 'android.readLog' },
        short: ['output']
      },
      query: logQuery,
      besides: besidesDeviceContent,
      response: z.object(runtimeLogSchema.shape)
    },
    async ({ params, url, request }) => {
      const { source, level, ...wanted } = parseRouteQuery(url, logQuery, 'Invalid log query.')
      if (level && source !== 'adb')
        throw new PublicActionError('Only the log of the source adb has levels.', { code: 'validation', status: 400 })
      const isFiltered = level !== undefined || Boolean(wanted.search)
      const log = await readApplicationLogs(
        { id: params.id, source, tail: linesToRead(wanted, isFiltered) },
        { response: 'api', signal: request.signal }
      )
      const keep = (line: string) => !level || levelLetters[level].includes(levelOfLine(line) ?? '-')
      return { ...log, output: newestText(log.output, wanted, keep) }
    }
  ),
  apps.get(
    '/apps/{id}/files',
    'List the files of an app',
    {
      assistant: {
        rule: 'android.files',
        name: 'android.listFiles',
        workflow: { twin: 'android.listFiles' },
        short: ['path', 'type', 'sizeBytes'],
        permissions: ['applications:transfer-files']
      },
      description: 'The content of one folder of a running device.',
      query: filesQuery,
      besides: besidesDeviceContent,
      response: z.object(listPageOf(file))
    },
    async ({ params, url, request }) => {
      const query = parseRouteQuery(url, filesQuery, 'Invalid file query.')
      const path = runtimeFilePath(query.path, 'directory')
      await assertCanTransferApplicationFiles(params.id)
      const files = await orchestratorAppRuntimeClient.listFiles(params.id, path, request.signal)
      return pageOfList(
        files.filter(({ name }) => hasText(query.search, name)),
        query
      )
    }
  ),
  apps.post(
    '/apps/{id}/folders',
    'Make a folder in an app',
    {
      assistant: {
        rule: 'android.files',
        name: 'android.createFolder',
        workflow: { done: 'at-once', creates: null, rare: true },
        permissions: ['applications:manage-files']
      },
      besides: besidesDeviceContent,
      response: file,
      body: z.strictObject({ parentPath: folder, name: runtimeFileNameField }),
      status: 201
    },
    async ({ params }, { parentPath, name }) =>
      actionData(createApplicationRuntimeDirectoryAction(params.id, parentPath, name))
  ),
  apps.patch(
    '/apps/{id}/files',
    'Rename a file or folder of an app',
    {
      assistant: { rule: 'android.files', name: 'android.renameFile', permissions: ['applications:manage-files'] },
      besides: besidesDeviceContent,
      response: file,
      body: z.strictObject({ path: filePath, name: runtimeFileNameField.describe('The new name, without a path.') })
    },
    async ({ params }, { path, name }) => actionData(renameApplicationRuntimeFileAction(params.id, path, name))
  ),
  apps.delete(
    '/apps/{id}/files',
    'Delete a file or folder of an app',
    {
      assistant: {
        rule: 'android.deleteFiles',
        name: 'android.deleteFile',
        workflow: { twin: 'android.deleteFile' },
        losesData: true
      },
      description: 'A folder goes with everything in it.',
      besides: besidesDeviceContent,
      response: z.object({ deleted: z.boolean(), path: z.string(), type: z.string() }),
      body: z.strictObject({ path: filePath })
    },
    async ({ params }, { path }) => actionData(deleteApplicationRuntimeFileAction(params.id, path))
  ),
  apps.post(
    '/apps/{id}/file-upload-addresses',
    'Get an address to upload a file to an app',
    {
      assistant: [
        {
          rule: 'android.files',
          name: 'android.createFileUpload',
          workflow: { not: 'answers-a-secret' },
          secret: true,
          permissions: ['applications:transfer-files'],
          when: { overwrite: false }
        },
        {
          rule: 'android.deleteFiles',
          name: 'android.createFileReplacement',
          workflow: { not: 'answers-a-secret' },
          secret: true,
          when: { overwrite: true },
          losesData: true,
          description: 'Replaces a file that has the same name.'
        }
      ],
      description:
        'Takes one file, as the field `file` of a multipart form, and works once within 10 minutes. The file keeps its name. Anybody who has the address can use it, so send the file yourself.',
      besides: besidesDeviceContent,
      response: transferAddress,
      body: z.strictObject({
        path: folder,
        overwrite: z.boolean().describe('Replaces a file that has the same name. Otherwise the upload is refused.')
      }),
      status: 201
    },
    ({ params, actor }, { path, overwrite }) =>
      createTransfer(actor, {
        kind: 'fileUpload',
        id: params.id,
        path: runtimeFilePath(path, 'directory'),
        overwrite
      })
  ),
  apps.post(
    '/apps/{id}/file-download-addresses',
    'Get an address to download a file of an app from',
    {
      assistant: {
        rule: 'android.files',
        name: 'android.createFileDownload',
        workflow: { not: 'answers-a-secret' },
        secret: true,
        permissions: ['applications:transfer-files']
      },
      description:
        'For one file of up to 25 MiB. It works once within 10 minutes. Anybody who has it can use it, so download the file yourself.',
      besides: besidesDeviceContent,
      response: transferAddress,
      body: z.strictObject({ path: filePath }),
      status: 201
    },
    ({ params, actor }, { path }) =>
      createTransfer(actor, { kind: 'fileDownload', id: params.id, path: runtimeFilePath(path, 'file') })
  )
]
