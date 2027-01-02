import {
  dockerRemovalSchema,
  dockerVolumeSchema,
  dockerVolumeSizeCancelSchema,
  dockerVolumeSizeRefreshSchema,
  measureVolumeSizesSchema
} from '@rebroid/core/contracts/docker'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { readPlatformVolumes } from '@/server/orchestrator/platform/inventory-reads'
import {
  cancelPlatformVolumeSizeMeasurementAction,
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { readPlatformVolumeDetails } from '@/server/orchestrator/platform/volume-reads'
import {
  belongsToRebroid,
  docker,
  inventoryOf,
  inventoryPage,
  inventoryQuery,
  isOfRebroid,
  maskedValues,
  onHost,
  project,
  projectOf,
  refOf,
  relatedContainer,
  relatedContainerOf
} from './docker-shared'
import { actionData } from './operation'
import type { PlatformVolume } from '@/shared/contracts/platform'

const fields = dockerVolumeSchema.shape
const volumeFields = {
  name: fields.name.describe('Names the volume in the other operations.'),
  driver: fields.driver,
  createdAt: fields.createdAt,
  project,
  belongsToRebroid,
  machineName: z.string().nullable().describe('The device whose data it holds.'),
  size: z.object(fields.size.pick({ bytes: true, measuredAt: true, state: true }).shape)
}
const listed = z.object({ ...onHost, ...volumeFields, containerCount: z.number() })
const details = z.object({
  hostId: onHost.hostId,
  ...volumeFields,
  labels: z.record(z.string(), z.string()),
  usedBy: z.array(relatedContainer)
})

const viewOf = (volume: PlatformVolume) => ({
  ...volume,
  project: projectOf(volume),
  belongsToRebroid: isOfRebroid(volume),
  machineName: volume.applicationName ?? null,
  containerCount: volume.containers.length
})

const listQuery = inventoryQuery.extend({
  used: z.stringbool().optional().describe('Whether a container mounts it, also one that is off.')
})

const path = '/docker/hosts/{hostId}/volumes/{id}'

export const dockerVolumeOperations = [
  docker.get(
    '/docker/volumes',
    'List the volumes of all Docker hosts',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.listVolumes',
        workflow: { lists: { items: 'volume' } },
        short: ['hostId', 'name', 'size.bytes', 'containerCount', 'project', 'machineName', 'belongsToRebroid']
      },
      query: listQuery,
      response: inventoryOf(listed)
    },
    async ({ request, url }) => {
      const query = parseRouteQuery(url, listQuery, 'Invalid volume list query.')
      return inventoryPage(await readPlatformVolumes({ response: 'api', signal: request.signal }), query, {
        names: ({ name }) => [name],
        keep: ({ containers }) => query.used === undefined || containers.length > 0 === query.used,
        view: viewOf
      })
    }
  ),
  docker.get(
    path,
    'Read a volume with the containers that mount it',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getVolume',
        workflow: { lists: { usedBy: 'container' } },
        short: [
          'name',
          'driver',
          'size.bytes',
          'project',
          'machineName',
          'belongsToRebroid',
          'usedBy.name',
          'usedBy.state'
        ]
      },
      response: details
    },
    async ({ params }) => {
      const { volume, relatedContainers } = await readPlatformVolumeDetails(refOf(params))
      return {
        ...viewOf(volume),
        hostId: params.hostId,
        labels: maskedValues(volume.labels),
        usedBy: relatedContainers.map(relatedContainerOf)
      }
    }
  ),
  docker.delete(
    path,
    'Remove a volume with its data',
    {
      assistant: { rule: 'docker.removeData', name: 'docker.removeVolume', losesData: true },
      description: 'Everything in it is gone for good. Only one that no container mounts.',
      response: z.object(dockerRemovalSchema.shape)
    },
    ({ params }) => actionData(removePlatformVolumeAction(refOf(params)))
  ),
  docker.post(
    '/docker/hosts/{hostId}/volume-sizes',
    'Measure the sizes of the volumes of a Docker host',
    {
      assistant: {
        rule: 'docker.write',
        name: 'docker.measureVolumes',
        workflow: { done: 'at-once', fields: { volumeNames: 'volume' } }
      },
      description:
        'Answers before it is done. It reads every file, which can take long. The list of volumes shows the sizes.',
      body: z.strictObject(measureVolumeSizesSchema.shape).optional(),
      response: z.object(dockerVolumeSizeRefreshSchema.shape),
      status: 202
    },
    ({ params }, body) =>
      actionData(measurePlatformVolumeSizesAction({ hostId: params.hostId, volumeNames: body?.volumeNames }))
  ),
  docker.post(
    '/docker/hosts/{hostId}/volume-sizes/cancel',
    'Stop measuring the sizes of volumes',
    {
      assistant: { rule: 'docker.write', name: 'docker.cancelVolumeMeasurement' },
      response: z.object(dockerVolumeSizeCancelSchema.shape)
    },
    ({ params }) => actionData(cancelPlatformVolumeSizeMeasurementAction(params.hostId))
  )
]
