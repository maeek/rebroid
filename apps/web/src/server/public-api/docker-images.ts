import { imagePullSchema } from '@rebroid/core/contracts/container-images'
import { dockerInventoryImageSchema, dockerRemovalSchema } from '@rebroid/core/contracts/docker'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { checkImageUpdates } from '@/server/orchestrator/platform/container-updates'
import {
  getPlatformImageAction,
  pullPlatformImageAction,
  removePlatformImageAction
} from '@/server/orchestrator/platform/image-actions'
import { readImagePull } from '@/server/orchestrator/platform/image-pulls'
import { readPlatformImages } from '@/server/orchestrator/platform/inventory-reads'
import { readImageInspect } from '@/shared/model/platform/docker-inspect'
import { maskSecrets } from '@/shared/model/secret-values'
import {
  docker,
  inventoryOf,
  inventoryPage,
  inventoryQuery,
  masked,
  maskedValues,
  maskedVariables,
  onHost,
  refOf,
  relatedContainer,
  relatedContainerOf,
  updateCheck
} from './docker-shared'
import { actionData } from './operation'
import { imagePull } from './steps/follows'
import type { PlatformInventoryImage } from '@/shared/contracts/platform'

const fields = dockerInventoryImageSchema.shape
const imageFields = {
  id: fields.id,
  shortId: fields.shortId.describe('The start of the id. The other operations take it in place of the id.'),
  names: z.array(z.string()),
  sizeBytes: fields.sizeBytes,
  createdAt: fields.createdAt,
  containers: fields.containers.describe('How many containers use it.'),
  devices: z.array(z.object({ id: z.string(), name: z.string() })).describe('Devices that are set to run it.'),
  update: fields.update,
  updateReference: fields.updateReference
}
const listed = z.object({ ...onHost, ...imageFields })

const maybeText = z.string().nullable()
const details = z.object({
  hostId: onHost.hostId,
  ...imageFields,
  digests: z.array(z.string()),
  architecture: maybeText,
  os: maybeText,
  user: maybeText,
  workingDir: maybeText,
  entrypoint: maybeText,
  command: maybeText,
  env: z.array(z.object({ name: z.string(), value: z.string() })),
  exposedPorts: z.array(z.string()),
  volumes: z.array(z.string()),
  labels: z.record(z.string(), z.string()),
  usedBy: z.array(relatedContainer)
})

const viewOf = (image: PlatformInventoryImage) => ({
  ...image,
  names: image.repoTags.filter(name => !name.startsWith('<none>')),
  devices: image.applications
})

const listQuery = inventoryQuery.extend({
  search: z.string().trim().max(255).optional().describe('Part of a name or of the id.'),
  used: z.stringbool().optional().describe('Whether a container uses it.'),
  update: fields.update.unwrap().optional().describe('`available` finds those with a newer version.')
})

const pullView = z.object({
  ...imagePullSchema.shape,
  replacesId: z
    .string()
    .nullable()
    .describe('The image that has the name until the pull is over. Send it back to learn what became of it.')
})
const pullQuery = z.object({ replacesId: z.string().max(256).optional().describe('From the start of the pull.') })

export const dockerImageOperations = [
  docker.get(
    '/docker/images',
    'List the images of all Docker hosts',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.listImages',
        workflow: { lists: { items: 'image' } },
        short: ['hostId', 'shortId', 'names', 'sizeBytes', 'containers', 'update']
      },
      query: listQuery,
      response: inventoryOf(listed)
    },
    async ({ url }) => {
      const query = parseRouteQuery(url, listQuery, 'Invalid image list query.')
      return inventoryPage(await readPlatformImages(), query, {
        names: image => [...image.repoTags, image.id],
        keep: image =>
          (query.used === undefined || image.containers > 0 === query.used) &&
          (query.update === undefined || image.update === query.update),
        view: viewOf
      })
    }
  ),
  docker.get(
    '/docker/hosts/{hostId}/images/{id}',
    'Read an image',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getImage',
        workflow: { lists: { usedBy: 'container' } },
        short: [
          'names',
          'sizeBytes',
          'createdAt',
          'architecture',
          'update',
          'exposedPorts',
          'volumes',
          'usedBy.name',
          'usedBy.state'
        ]
      },
      description: masked,
      response: details
    },
    async ({ params }) => {
      const { image, inspect, relatedContainers } = await getPlatformImageAction(refOf(params))
      const { entrypoint, command, env, labels, ...facts } = readImageInspect(inspect)
      return {
        ...facts,
        ...viewOf(image),
        hostId: params.hostId,
        digests: image.repoDigests,
        entrypoint: entrypoint && maskSecrets(entrypoint),
        command: command && maskSecrets(command),
        env: maskedVariables(env),
        labels: maskedValues(labels),
        usedBy: relatedContainers.map(relatedContainerOf)
      }
    }
  ),
  docker.post(
    '/docker/image-update-checks',
    'Ask the registries for newer versions of all images',
    {
      assistant: { rule: 'docker.update', name: 'docker.checkImageUpdates' },
      description: 'Can take a minute and a half. Downloads nothing. The list of images shows the result.',
      response: updateCheck
    },
    // It goes on without the caller, so that the same key gets its answer later.
    () => checkImageUpdates()
  ),
  docker.post(
    '/docker/hosts/{hostId}/image-pulls',
    'Pull an image',
    {
      assistant: { rule: 'docker.update', name: 'docker.pullImage', workflow: { done: imagePull } },
      description:
        'Answers before the download is done. Read the pull to follow it. Containers keep running on the image they have.',
      body: z.strictObject({
        image: z
          .string()
          .min(1)
          .max(512)
          .describe('Such as `nginx:latest` from Docker Hub or `ghcr.io/owner/image:tag`.')
      }),
      response: pullView,
      status: 202
    },
    async ({ params }, { image }) => {
      const pull = await actionData(
        pullPlatformImageAction({ registry: 'from-reference', draft: image, hostId: params.hostId })
      )
      return { ...pull, replacesId: pull.replacesId ?? null }
    }
  ),
  docker.get(
    '/docker/image-pulls/{jobId}',
    'Read how the pull of an image goes',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getImagePull',
        workflow: { rare: true, fields: { replacesId: 'plain' } },
        short: ['image', 'phase', 'replaced']
      },
      query: pullQuery,
      response: z.object({
        ...imagePullSchema.shape,
        replaced: z
          .object({
            newer: z.boolean().describe('False when the host had the newest image already.'),
            containers: z.number().describe('How many containers stay on the old image until they are updated.')
          })
          .nullable()
          .describe('What became of the image in `replacesId`. Null until the pull is over, or when it is not known.')
      })
    },
    ({ params, url }) => {
      const { replacesId = null } = parseRouteQuery(url, pullQuery, 'Invalid image id.')
      return readImagePull({ jobId: params.jobId, replacesId })
    }
  ),
  docker.delete(
    '/docker/hosts/{hostId}/images/{id}',
    'Remove an image',
    {
      assistant: { rule: 'docker.remove', name: 'docker.removeImage', losesData: true },
      description: 'An image that was built here and not pushed is gone for good.',
      body: z
        .strictObject({
          force: z.boolean().default(false).describe('Also with several names, or while stopped containers use it.')
        })
        .optional(),
      response: z.object(dockerRemovalSchema.shape)
    },
    ({ params }, body) => actionData(removePlatformImageAction({ ...refOf(params), force: body?.force ?? false }))
  )
]
