import {
  dockerCleanUpItemSchema,
  dockerCleanUpPreviewSchema,
  dockerCleanUpRunSchema,
  dockerCleanUpSettingsSchema,
  runDockerCleanUpSchema,
  updateDockerCleanUpSettingsSchema
} from '@rebroid/core/contracts/docker-clean-up'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import {
  previewCleanUp,
  readCleanUpRun,
  readCleanUpSettings,
  saveCleanUpSettings,
  startCleanUp
} from '@/server/platform/docker-clean-up'
import { docker } from './docker-shared'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { dockerCleanUp } from './steps/follows'

const kinds = ['containers', 'networks', 'images', 'volumes'] as const

const previewQuery = listPageQuery.extend({
  kind: z.enum(kinds).default('containers').describe('What to list. `counts` has all kinds in any case.'),
  search: searchFilter('Part of the name.')
})
const run = z.object(dockerCleanUpRunSchema.shape)
const settings = z.object(dockerCleanUpSettingsSchema.shape)
const chosen = runDockerCleanUpSchema.shape

/** What is unused on each Docker host, by the same settings. The orchestrator keeps what Rebroid and its machines need, for everybody. */
export const dockerCleanUpOperations = [
  docker.get(
    '/docker/clean-up/settings',
    'Read what a Docker clean-up removes',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getCleanUpSettings',
        short: ['containers', 'networks', 'images', 'volumes', 'buildCache']
      },
      response: settings
    },
    readCleanUpSettings
  ),
  docker.patch(
    '/docker/clean-up/settings',
    'Set what a Docker clean-up removes',
    {
      assistant: { rule: 'docker.removeData', name: 'docker.updateCleanUpSettings', losesData: true },
      description:
        'Send all of them. Scheduled clean-ups remove what they name without asking again, also while you are gone.',
      body: z.strictObject(updateDockerCleanUpSettingsSchema.shape),
      response: settings
    },
    ({ actor }, body) => {
      // They always cover containers and images too, which have a rule of their own.
      assertAssistantMay(actor, 'docker.remove')
      return saveCleanUpSettings(body)
    }
  ),
  docker.get(
    '/docker/hosts/{hostId}/clean-up/preview',
    'List what a clean-up of a Docker host would remove now',
    {
      assistant: { rule: 'docker.read', name: 'docker.previewCleanUp', short: ['id', 'name', 'sizeBytes'] },
      description: 'What Rebroid and its machines need is never in it.',
      query: previewQuery,
      response: z.object({
        counts: z.object(
          Object.fromEntries(kinds.map(kind => [kind, z.number()])) as Record<(typeof kinds)[number], z.ZodNumber>
        ),
        buildCache: dockerCleanUpPreviewSchema.shape.buildCache,
        ...listPageOf(z.object(dockerCleanUpItemSchema.shape))
      })
    },
    async ({ request, url, params }) => {
      const { kind, search, ...page } = parseRouteQuery(url, previewQuery, 'Invalid clean-up query.')
      const preview = await previewCleanUp(params.hostId, request.signal)
      return {
        counts: {
          containers: preview.containers.length,
          networks: preview.networks.length,
          images: preview.images.length,
          volumes: preview.volumes.length
        },
        buildCache: preview.buildCache,
        ...pageOfList(
          preview[kind].filter(({ name }) => hasText(search, name)),
          page
        )
      }
    }
  ),
  docker.post(
    '/docker/hosts/{hostId}/clean-up/run',
    'Remove unused containers, networks, images, volumes and build cache of a Docker host',
    {
      assistant: {
        rule: 'docker.removeData',
        name: 'docker.runCleanUp',
        workflow: { done: dockerCleanUp, fields: { networks: 'network', images: 'image', volumes: 'volume' } },
        losesData: true
      },
      description:
        'Removes what you name from the preview, if it is still unused. Data in volumes and files in containers are gone for good. Answers before it is done. Read the clean-up to follow it.',
      body: z.strictObject({
        containers: chosen.containers.default([]),
        networks: chosen.networks.default([]),
        images: chosen.images.default([]),
        volumes: chosen.volumes.default([]),
        buildCache: chosen.buildCache.default(false)
      }),
      response: run,
      status: 202
    },
    async ({ actor, params }, body) => {
      // The rule of the action is about networks and volumes. These have one of their own.
      if (body.containers.length > 0 || body.images.length > 0) assertAssistantMay(actor, 'docker.remove')
      return startCleanUp(params.hostId, body)
    }
  ),
  docker.get(
    '/docker/hosts/{hostId}/clean-up/run',
    'Read how the last clean-up of a Docker host goes',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getCleanUp',
        short: ['state', 'chosen', 'removed', 'finishedAt']
      },
      response: run
    },
    ({ params }) => readCleanUpRun(params.hostId)
  )
]
