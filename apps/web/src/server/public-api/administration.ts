import { serviceHealthSchema } from '@rebroid/core/contracts/diagnostics'
import { jobDetailsSchema, jobSchema } from '@rebroid/core/contracts/jobs'
import {
  logLevelSettingsSchema,
  serviceLogsQuerySchema,
  serviceLogsSchema,
  updateLogLevelsSchema
} from '@rebroid/core/contracts/logging'
import { metricSettingsStateSchema, updateMetricSettingsSchema } from '@rebroid/core/contracts/metrics'
import { releaseCheckSchema } from '@rebroid/core/contracts/release-check'
import { remoteDesktopSettingsSchema, updateRemoteDesktopSettingsSchema } from '@rebroid/core/contracts/remote-desktops'
import { storageStateSchema, updateStorageSettingsSchema } from '@rebroid/core/contracts/storage'
import { systemResourcesSchema } from '@rebroid/core/contracts/system-resources'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  getOrchestratorHealthSummaryAction,
  repairDisplaySidecarAction
} from '@/server/orchestrator/diagnostics/actions'
import { readJob, readJobs } from '@/server/orchestrator/jobs/reads'
import { readLogLevelSettings, saveLogLevels } from '@/server/platform/log-level-settings'
import { readMetricSettings, saveMetricSettings } from '@/server/platform/metric-settings'
import { getSystemResources } from '@/server/platform/queries'
import { checkRelease, readReleaseStatus } from '@/server/platform/release-status'
import { readRemoteDesktopSettings, saveRemoteDesktopSettings } from '@/server/platform/remote-desktop-settings'
import { readServiceLogs } from '@/server/platform/service-logs'
import { readStorage, saveStorageSettings } from '@/server/platform/storage'
import { besidesPlatform, resource } from './operation'
import { resultOf } from './virtual-machine-view'

const health = z.object({
  ok: serviceHealthSchema.shape.ok,
  status: serviceHealthSchema.shape.status,
  message: serviceHealthSchema.shape.message
})
const healthView = z.object({
  ok: z.boolean(),
  services: z
    .record(z.string(), z.union([health, z.record(z.string(), health)]))
    .describe('By service. An optional part of Rebroid has one entry for each of its hosts or checks.')
})

const startedBy = z
  .object({ id: z.string(), name: z.string().nullable() })
  .nullable()
  .describe('The account that started it. Null when Rebroid did, as on a schedule.')
const jobView = z.object({ ...jobSchema.omit({ startedByUserId: true }).shape, startedBy })
const jobDetails = z.object({ ...jobDetailsSchema.omit({ startedByUserId: true }).shape, startedBy })
const jobsQuery = z.object({
  before: z.uuid().optional().describe('The last job of the page before, to go on after it.')
})
const jobQuery = z.object({
  lines: z.coerce.number().int().min(1).max(500).default(100).describe('How many of its last lines to read.')
})

const logView = z.object({
  sources: z.array(
    z.object(
      serviceLogsSchema.shape.sources.element.pick({
        component: true,
        containerName: true,
        state: true,
        available: true
      }).shape
    )
  ),
  entries: z
    .array(z.object({ component: z.string(), timestamp: z.string().nullable(), text: z.string() }))
    .describe('The newest lines of all services together, the oldest of them first.')
})
const logQuery = z.object({
  tail: serviceLogsQuerySchema.shape.tail
    .unwrap()
    .default(100)
    .describe('How many lines to read. Ask for fewer, or for a shorter time, when the answer is cut.'),
  sinceSeconds: serviceLogsQuerySchema.shape.sinceSeconds
})

const releaseView = z.object({
  ...releaseCheckSchema.shape,
  automaticChecks: z.boolean().describe('Whether Rebroid looks for a new release by itself.')
})
type Release = Awaited<ReturnType<typeof readReleaseStatus>>
const viewOfRelease = ({ automatic, ...release }: Release) => ({ ...release, automaticChecks: automatic.enabled })

const platform = resource('platform:read', 'platform:write', besidesPlatform)

export const administrationOperations = [
  platform.get(
    '/platform/health',
    'Read the health of the services of Rebroid',
    { assistant: { rule: 'admin.read', name: 'platform.getHealth' }, response: healthView },
    () => getOrchestratorHealthSummaryAction()
  ),
  platform.get(
    '/platform/resources',
    'Read what the server has and what the containers of Rebroid use',
    {
      assistant: { rule: 'admin.read', name: 'platform.getResources' },
      response: z.object(systemResourcesSchema.omit({ containers: true }).shape)
    },
    ({ request }) => getSystemResources(request.signal)
  ),
  platform.get(
    '/platform/logs',
    'Read the logs of the services of Rebroid',
    { assistant: { rule: 'admin.read', name: 'platform.readLogs' }, query: logQuery, response: logView },
    async ({ url, request }) => {
      const { tail, sinceSeconds = null } = parseRouteQuery(url, logQuery, 'Invalid line count or time window.')
      const { sources, entries } = await readServiceLogs({ tail, sinceSeconds }, request.signal)
      const components = new Map(sources.map(({ containerId, component }) => [containerId, component]))
      return {
        sources,
        entries: entries.map(({ containerId, timestamp, text }) => ({
          component: components.get(containerId) ?? containerId,
          timestamp,
          text
        }))
      }
    }
  ),
  platform.post(
    '/platform/display-service/restart',
    'Restart the service that streams the screens of Android devices',
    {
      assistant: { rule: 'admin.maintenance', name: 'platform.restartDisplayService' },
      description: 'Open viewers lose their picture until they connect again.',
      response: health
    },
    () => resultOf(repairDisplaySidecarAction())
  ),
  platform.get(
    '/platform/jobs',
    'List background jobs',
    {
      assistant: { rule: 'admin.read', name: 'job.list' },
      description: 'What Rebroid does in the background, such as pulls, updates, downloads and backups.',
      query: jobsQuery,
      response: z.object({ running: z.array(jobView), ended: z.array(jobView), hasMore: z.boolean() })
    },
    ({ url }) => readJobs(parseRouteQuery(url, jobsQuery, 'Invalid job.'))
  ),
  platform.get(
    '/platform/jobs/{id}',
    'Read a background job and its last lines',
    { assistant: { rule: 'admin.read', name: 'job.get' }, query: jobQuery, response: jobDetails },
    async ({ params, url }) => {
      const query = parseRouteQuery(url, jobQuery, 'Read between 1 and 500 lines.')
      const job = await readJob({ id: params.id })
      const lines = job.lines.slice(-query.lines)
      return { ...job, lines, linesLeftOut: job.linesLeftOut + job.lines.length - lines.length }
    }
  ),
  platform.get(
    '/platform/release',
    'Read whether there is a newer release of Rebroid',
    {
      assistant: { rule: 'admin.read', name: 'release.get' },
      description: 'Rebroid never updates itself. Somebody does it on the server.',
      response: releaseView
    },
    async () => viewOfRelease(await readReleaseStatus())
  ),
  platform.post(
    '/platform/release/check',
    'Look for a newer release of Rebroid now',
    {
      assistant: { rule: 'admin.maintenance', name: 'release.check' },
      description: 'Asks GitHub.',
      response: releaseView
    },
    async () => viewOfRelease(await checkRelease())
  ),
  platform.get(
    '/platform/storage',
    'Read where Rebroid keeps its data and how much space it takes',
    {
      assistant: { rule: 'admin.read', name: 'platform.getStorage' },
      response: z.object(storageStateSchema.shape)
    },
    () => readStorage()
  ),
  platform.patch(
    '/platform/storage',
    'Change how much space Rebroid keeps free',
    {
      assistant: { rule: 'admin.settings', name: 'platform.updateStorage' },
      body: z.strictObject(updateStorageSettingsSchema.shape),
      response: z.object(storageStateSchema.shape)
    },
    (_, body) => saveStorageSettings(body)
  ),
  platform.get(
    '/platform/log-levels',
    'Read the log levels of the services',
    {
      assistant: { rule: 'admin.read', name: 'platform.getLogLevels' },
      response: z.object(logLevelSettingsSchema.shape)
    },
    () => readLogLevelSettings()
  ),
  platform.patch(
    '/platform/log-levels',
    'Change the log levels of services',
    {
      assistant: { rule: 'admin.settings', name: 'platform.updateLogLevels' },
      body: z.strictObject(updateLogLevelsSchema.shape),
      response: z.object(logLevelSettingsSchema.shape)
    },
    (_, body) => saveLogLevels(body)
  ),
  platform.get(
    '/platform/metrics',
    'Read how hosts are measured',
    {
      assistant: { rule: 'admin.read', name: 'platform.getMetricSettings' },
      response: z.object(metricSettingsStateSchema.shape)
    },
    () => readMetricSettings()
  ),
  platform.patch(
    '/platform/metrics',
    'Change how hosts are measured and how long the measurements are kept',
    {
      assistant: { rule: 'admin.settings', name: 'platform.updateMetricSettings', losesData: true },
      description: 'Measurements that are older than the new period are deleted.',
      body: z.strictObject(updateMetricSettingsSchema.shape),
      response: z.object(metricSettingsStateSchema.shape)
    },
    (_, body) => saveMetricSettings(body)
  ),
  platform.get(
    '/platform/remote-desktops',
    'Read the settings of remote desktops',
    {
      assistant: { rule: 'admin.read', name: 'platform.getRemoteDesktopSettings' },
      response: z.object(remoteDesktopSettingsSchema.shape)
    },
    () => readRemoteDesktopSettings()
  ),
  platform.patch(
    '/platform/remote-desktops',
    'Change the settings of remote desktops',
    {
      assistant: { rule: 'admin.features', name: 'platform.updateRemoteDesktopSettings' },
      body: z.strictObject(updateRemoteDesktopSettingsSchema.shape),
      response: z.object(remoteDesktopSettingsSchema.shape)
    },
    (_, body) => saveRemoteDesktopSettings(body)
  )
]
