import {
  gappsCacheClearSchema,
  imageBuildJobSchema,
  startGappsBuildSchema
} from '@rebroid/core/contracts/container-images'
import { z } from 'zod'
import { parseRouteInput, parseRouteQuery } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import { listGappsBuildPresetsAction } from '@/server/orchestrator/platform/image-actions'
import {
  cancelImageBuild,
  clearGappsCache,
  gappsAndroidVersionSchema,
  getImageBuildJob,
  startGappsBuild
} from '@/server/platform/image-build-service'
import { logLinesQuery, newestText } from './log-lines'
import { resource } from './operation'
import { imageBuild } from './steps/follows'

const longestLog = 20_000

const jobView = z.object(
  imageBuildJobSchema.pick({
    id: true,
    targetImage: true,
    baseImage: true,
    androidVersion: true,
    buildKind: true,
    status: true,
    phase: true,
    logTail: true,
    error: true,
    createdAt: true,
    startedAt: true,
    finishedAt: true
  }).shape
)
type Job = Awaited<ReturnType<typeof getImageBuildJob>>
const viewOf = (job: Job) => ({ ...job, logTail: job.logTail.slice(-longestLog) })

const logQuery = z.object(logLinesQuery)

const docker = resource('docker:read', 'docker:write')

/** Device images with Google Play, which Rebroid builds on its own host. */
export const imageBuildOperations = [
  docker.get(
    '/image-builds/google-play',
    'List the Android versions that an image with Google Play can be built for',
    {
      assistant: {
        rule: 'docker.read',
        name: 'imageBuild.listGooglePlay',
        short: ['androidVersion', 'baseImage', 'defaultTargetImage']
      },
      response: z.array(z.object({ androidVersion: z.string(), baseImage: z.string(), defaultTargetImage: z.string() }))
    },
    async () => {
      await requireFeature('feature.image-builder', 'api')
      return (await listGappsBuildPresetsAction()).presets
    }
  ),
  docker.post(
    '/image-builds/google-play',
    'Build a device image with Google Play',
    {
      assistant: { rule: 'docker.write', name: 'imageBuild.startGooglePlay', workflow: { done: imageBuild } },
      body: z.strictObject(startGappsBuildSchema.shape),
      response: jobView,
      status: 202
    },
    async (_, body) => viewOf(await startGappsBuild(body))
  ),
  docker.delete(
    '/image-builds/google-play/cache/{androidVersion}',
    'Clear the build cache of images with Google Play',
    {
      assistant: { rule: 'docker.write', name: 'imageBuild.clearGooglePlayCache', workflow: { rare: true } },
      description: 'The next build for this Android version downloads everything again.',
      response: z.object(gappsCacheClearSchema.shape)
    },
    ({ params }) =>
      clearGappsCache(parseRouteInput(gappsAndroidVersionSchema, params.androidVersion, 'Unknown Android version.'))
  ),
  docker.get(
    '/image-builds/{id}',
    'Read an image build and the end of its log',
    {
      assistant: {
        rule: 'docker.read',
        name: 'imageBuild.get',
        short: ['targetImage', 'status', 'phase', 'error', 'logTail']
      },
      query: logQuery,
      response: jobView
    },
    async ({ params, url }) => {
      const wanted = parseRouteQuery(url, logQuery, 'Invalid number of lines or search.')
      const job = await getImageBuildJob(params.id)
      return viewOf({ ...job, logTail: newestText(job.logTail, wanted) })
    }
  ),
  docker.post(
    '/image-builds/{id}/cancel',
    'Cancel an image build',
    { assistant: { rule: 'docker.write', name: 'imageBuild.cancel' }, response: jobView },
    async ({ params }) => viewOf(await cancelImageBuild(params.id))
  )
]
