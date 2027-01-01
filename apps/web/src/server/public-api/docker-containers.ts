import {
  containerChangesSchema,
  containerCopySchema,
  containerSettingsSchema,
  containerUpdateSchema,
  copyContainerSchema,
  dockerContainerChangeSchema,
  dockerContainerLogSchema,
  dockerContainerProcessesSchema,
  dockerContainerRowSchema,
  dockerContainerStartSchema,
  dockerContainerStatsSchema,
  dockerContainerStopSchema,
  dockerRemovalSchema,
  renameDockerContainerSchema,
  startContainerEditSchema,
  startedContainerUpdateSchema
} from '@rebroid/core/contracts/docker'
import { containerMetricsSchema, metricRangeQuerySchema } from '@rebroid/core/contracts/metrics'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { assertMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import {
  copyPlatformContainerAction,
  editPlatformContainerAction,
  getPlatformContainerAction,
  killPlatformContainerAction,
  pausePlatformContainerAction,
  readPlatformContainerSettingsAction,
  removePlatformContainerAction,
  renamePlatformContainerAction,
  restartPlatformContainerAction,
  startPlatformContainerAction,
  startPlatformContainerUpdatesAction,
  stopPlatformContainerAction,
  unpausePlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import {
  readPlatformContainerLogs,
  readPlatformContainerProcesses,
  readPlatformContainerStats
} from '@/server/orchestrator/platform/container-live-reads'
import { checkContainerUpdates, readContainerUpdate } from '@/server/orchestrator/platform/container-updates'
import { readPlatformContainers } from '@/server/orchestrator/platform/inventory-reads'
import { readContainerMetrics } from '@/server/orchestrator/platform/metric-reads'
import { readContainerInspect } from '@/shared/model/platform/docker-inspect'
import { maskSecrets, maskVariable, secretMask } from '@/shared/model/secret-values'
import { coarserHistory, pointsQuery } from './coarser-history'
import {
  belongsToRebroid,
  docker,
  inventoryOf,
  inventoryPage,
  inventoryQuery,
  isOfRebroid,
  masked,
  maskedValues,
  maskedVariables,
  onHost,
  project,
  projectOf,
  refOf,
  updateCheck,
  whileDockerIsOn
} from './docker-shared'
import { hasText, searchFilter } from './list-page'
import { linesToRead, logLinesQuery, newestLines } from './log-lines'
import { oneResult } from './one-result'
import { actionData, scopedMethod } from './operation'
import { containerJob } from './steps/follows'
import type {
  DockerResourceRef,
  OnDockerHost,
  PlatformContainer,
  PlatformContainerDetails
} from '@/shared/contracts/platform'

const fields = dockerContainerRowSchema.shape
const listed = z.object({
  ...onHost,
  id: fields.id,
  name: z.string().describe('The other operations take it in place of the id.'),
  image: fields.image,
  state: fields.state,
  status: fields.status,
  project,
  ports: fields.ports,
  belongsToRebroid,
  machineName: z.string().nullable().describe('The device it runs, when it is one.'),
  update: fields.update.nullish(),
  usage: fields.usage.nullish()
})

const nameOf = ({ names, shortId }: PlatformContainer) => names[0] ?? shortId

const viewOf = (container: OnDockerHost<PlatformContainer>) => ({
  ...container,
  name: nameOf(container),
  project: projectOf(container),
  belongsToRebroid: isOfRebroid(container),
  machineName: container.applicationName ?? null
})

const maybeText = z.string().nullable()
const maybeNumber = z.number().nullable()
const details = z.object({
  hostId: onHost.hostId,
  id: fields.id,
  name: z.string(),
  image: fields.image,
  imageId: fields.imageId,
  state: fields.state,
  status: fields.status,
  createdAt: fields.createdAt,
  project,
  belongsToRebroid,
  machineName: maybeText,
  ports: fields.ports,
  labels: z.record(z.string(), z.string()),
  startedAt: maybeText,
  finishedAt: maybeText,
  exitCode: maybeNumber,
  outOfMemory: z.boolean(),
  error: maybeText,
  health: z
    .object({
      status: maybeText,
      failingStreak: z.number(),
      test: maybeText,
      lastOutput: maybeText
    })
    .nullable(),
  restartPolicy: z.object({ name: z.string(), maximumRetries: maybeNumber }).nullable(),
  restartCount: maybeNumber,
  user: maybeText,
  workingDir: maybeText,
  entrypoint: maybeText,
  command: maybeText,
  env: z.array(z.object({ name: z.string(), value: z.string() })),
  mounts: z.array(z.object({ type: z.string(), source: maybeText, destination: z.string(), writable: z.boolean() })),
  networks: z.array(
    z.object({
      network: z.string(),
      ipAddress: maybeText,
      ipv6Address: maybeText,
      aliases: z.array(z.string())
    })
  ),
  networkMode: maybeText,
  memoryLimitBytes: maybeNumber,
  cpuLimit: maybeNumber,
  privileged: z.boolean(),
  readOnlyRootfs: z.boolean(),
  capabilitiesAdded: z.array(z.string()),
  devices: z.array(z.string()),
  hostNamespaces: z.array(z.string()).describe('What it shares with the host.')
})

/** Measurements are kept by container, and not found by its name alone. */
const withFullId = async ({ hostId, id }: DockerResourceRef): Promise<DockerResourceRef> => {
  if (/^[0-9a-f]{12,64}$/.test(id)) return { hostId, id }
  const { container } = await getPlatformContainerAction({ hostId, id })
  return { hostId, id: container.id }
}

const maskedText = (text: string | null) => text && maskSecrets(text)

const detailsOf = (hostId: string, { container, inspect, access }: PlatformContainerDetails) => {
  const { health, endpoints, entrypoint, command, error, env, ...facts } = readContainerInspect(inspect)
  return {
    ...container,
    ...facts,
    hostId,
    name: nameOf(container),
    project: projectOf(container),
    belongsToRebroid: isOfRebroid({ labels: container.labels, ownService: access?.ownService }),
    machineName: container.applicationName ?? null,
    labels: maskedValues(container.labels),
    error: maskedText(error),
    health: health && {
      ...health,
      test: maskedText(health.test),
      lastOutput: maskedText(health.runs[0]?.output ?? null)
    },
    entrypoint: maskedText(entrypoint),
    command: maskedText(command),
    env: maskedVariables(env),
    networks: endpoints
  }
}

const listQuery = inventoryQuery.extend({
  search: z.string().trim().max(255).optional().describe('Part of the name or the image.'),
  project: z.string().max(255).optional().describe('The exact name of a Docker Compose project.'),
  state: z.string().max(40).optional().describe('Such as `running`, `exited` or `paused`.'),
  update: fields.update.unwrap().optional().describe('`available` finds those with a newer image.')
})

const logsQuery = z.object({
  ...logLinesQuery,
  stream: dockerContainerLogSchema.shape.entries.element.shape.stream.optional(),
  sinceSeconds: z.enum(['900', '3600', '86400']).optional().describe('Only lines of this many last seconds.')
})
/** What the orchestrator reads of a log at once. */
const readLines = [100, 500, 1000]
const processesQuery = z.object({ search: searchFilter('Only processes with this text, such as a command.') })
const metricsQuery = z.object({ ...metricRangeQuerySchema.shape, points: pointsQuery })

const changes = containerChangesSchema.refine(
  ({ env }) => !Object.values(env?.set ?? {}).some(value => value.includes(secretMask)),
  { path: ['env', 'set'], error: 'This is a covered value, not the value itself. Leave the variable out to keep it.' }
)
const changeNotes =
  'Read the settings first. A list replaces the whole list, and what is left out stays. Mounts of the host itself, its container engine or data of Rebroid can be added only in the console.'
const losesFiles = 'Files written inside the container, outside its volumes and mounts, are lost.'

const use = scopedMethod('POST', 'containers:use')

/** Held to what the administrator allows tokens with this scope, as a workflow on a container is. */
const power: typeof use = (path, summary, contract, handle) =>
  whileDockerIsOn(use)(path, summary, contract, (context, body) => {
    assertMayUseKind(context.actor, 'container')
    return handle(context, body)
  })
const path = '/docker/hosts/{hostId}/containers/{id}'

export const dockerContainerOperations = [
  docker.get(
    '/docker/containers',
    'List the containers of all Docker hosts',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.listContainers',
        workflow: { lists: { items: 'container' } },
        short: ['hostId', 'name', 'image', 'status', 'project', 'update', 'belongsToRebroid']
      },
      query: listQuery,
      response: inventoryOf(listed)
    },
    async ({ url }) => {
      const query = parseRouteQuery(url, listQuery, 'Invalid container list query.')
      return inventoryPage(await readPlatformContainers(), query, {
        names: container => [nameOf(container), container.image],
        keep: container =>
          (query.project === undefined || projectOf(container) === query.project) &&
          (query.state === undefined || container.state === query.state) &&
          (query.update === undefined || container.update === query.update),
        view: viewOf
      })
    }
  ),
  docker.get(
    path,
    'Read a container',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainer',
        short: [
          'name',
          'image',
          'status',
          'exitCode',
          'outOfMemory',
          'error',
          'health.status',
          'health.lastOutput',
          'restartCount',
          'restartPolicy.name',
          'finishedAt',
          'project',
          'belongsToRebroid',
          'ports',
          'networks.network',
          'networks.ipAddress',
          'mounts.source',
          'mounts.destination'
        ]
      },
      description: masked,
      response: details
    },
    async ({ params }) => detailsOf(params.hostId, await getPlatformContainerAction(refOf(params)))
  ),
  docker.get(
    `${path}/logs`,
    'Read the last log lines of a container',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainerLogs',
        workflow: { twin: 'container.readLogs' },
        short: ['entries.text']
      },
      description: masked,
      query: logsQuery,
      response: z.object(dockerContainerLogSchema.pick({ collectedAt: true, entries: true }).shape)
    },
    async ({ params, request, url }) => {
      const { stream, sinceSeconds, ...wanted } = parseRouteQuery(url, logsQuery, 'Invalid log query.')
      const needed = linesToRead(wanted, stream !== undefined || Boolean(wanted.search))
      const log = await readPlatformContainerLogs(
        {
          ...refOf(params),
          tail: readLines.find(lines => lines >= needed) ?? needed,
          sinceSeconds: sinceSeconds ? Number(sinceSeconds) : null
        },
        { response: 'api', signal: request.signal }
      )
      // Covered before the search, which could otherwise tell what a covered value is.
      const entries = log.entries
        .filter(entry => !stream || entry.stream === stream)
        .map(entry => ({ ...entry, text: maskSecrets(entry.text) }))
      return { ...log, entries: newestLines(entries, wanted, ({ text }) => text) }
    }
  ),
  docker.get(
    `${path}/stats`,
    'Measure what a running container uses now',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainerStats',
        short: ['cpuUsagePercent', 'memoryUsageBytes', 'memoryLimitBytes', 'networkRxBytes', 'networkTxBytes']
      },
      response: z.object(dockerContainerStatsSchema.shape)
    },
    ({ params, request }) => readPlatformContainerStats(refOf(params), { response: 'api', signal: request.signal })
  ),
  docker.get(
    `${path}/metrics`,
    'Read what a container used over time',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainerMetrics',
        short: ['from', 'bucketSeconds', 'history.cpuPercent', 'history.memoryBytes']
      },
      query: metricsQuery,
      response: z.object(containerMetricsSchema.shape)
    },
    async ({ params, request, url }) => {
      const { points, range } = parseRouteQuery(url, metricsQuery, 'Invalid range or number of points.')
      const options = { response: 'api', signal: request.signal } as const
      const container = await withFullId(refOf(params))
      return coarserHistory(await readContainerMetrics({ ...container, range }, options), points)
    }
  ),
  docker.get(
    `${path}/processes`,
    'List what runs inside a container',
    {
      assistant: { rule: 'docker.read', name: 'docker.listContainerProcesses', short: ['titles', 'processes'] },
      description: masked,
      query: processesQuery,
      response: z.object(dockerContainerProcessesSchema.shape)
    },
    async ({ params, request, url }) => {
      const { search } = parseRouteQuery(url, processesQuery, 'Invalid process filter.')
      const { titles, processes } = await readPlatformContainerProcesses(refOf(params), {
        response: 'api',
        signal: request.signal
      })
      const covered = processes.map(row => row.map(maskSecrets))
      return { titles, processes: covered.filter(row => hasText(search, ...row)) }
    }
  ),
  docker.get(
    `${path}/settings`,
    'Read what an edit or a copy of a container starts from',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainerSettings',
        short: [
          'editRefusal',
          'copyRefusal',
          'values.image.reference',
          'values.image.hasMoved',
          'values.env.name',
          'values.ports',
          'values.portsRefusal',
          'values.mounts',
          'values.mountsRefusal',
          'values.limits',
          'values.restartPolicy'
        ]
      },
      description: `${masked} An edit keeps every variable that it does not name, so never send a covered value back.`,
      response: z.object(containerSettingsSchema.shape)
    },
    async ({ params }) => {
      const settings = await actionData(readPlatformContainerSettingsAction(refOf(params)))
      const { values } = settings
      if (!values) return settings
      const env = values.env.map(({ name, value, imageValue }) => ({
        name,
        value: maskVariable(name, value),
        imageValue: imageValue && maskVariable(name, imageValue)
      }))
      return { ...settings, values: { ...values, env } }
    }
  ),
  power(
    `${path}/start`,
    'Start a container',
    {
      assistant: { rule: 'docker.power', name: 'docker.startContainer', workflow: { twin: 'machine.start' } },
      response: z.object(dockerContainerStartSchema.shape)
    },
    ({ params }) => actionData(startPlatformContainerAction(refOf(params)))
  ),
  power(
    `${path}/stop`,
    'Stop a container',
    {
      assistant: {
        rule: 'docker.power',
        name: 'docker.stopContainer',
        workflow: { twin: 'machine.shutdown' },
        losesData: true
      },
      description: 'A container that removes itself when it stops is gone with its files.',
      response: z.object(dockerContainerStopSchema.shape)
    },
    ({ params }) => actionData(stopPlatformContainerAction(refOf(params)))
  ),
  power(
    `${path}/restart`,
    'Restart a container',
    {
      assistant: { rule: 'docker.power', name: 'docker.restartContainer', workflow: { twin: 'machine.restart' } },
      response: z.object(dockerContainerChangeSchema.shape)
    },
    ({ params }) => actionData(restartPlatformContainerAction(refOf(params)))
  ),
  power(
    `${path}/pause`,
    'Pause a container',
    {
      assistant: { rule: 'docker.power', name: 'docker.pauseContainer' },
      response: z.object(dockerContainerChangeSchema.shape)
    },
    ({ params }) => actionData(pausePlatformContainerAction(refOf(params)))
  ),
  power(
    `${path}/unpause`,
    'Resume a paused container',
    {
      assistant: { rule: 'docker.power', name: 'docker.unpauseContainer' },
      response: z.object(dockerContainerChangeSchema.shape)
    },
    ({ params }) => actionData(unpausePlatformContainerAction(refOf(params)))
  ),
  power(
    `${path}/kill`,
    'Force a container off',
    {
      assistant: { rule: 'docker.power', name: 'docker.killContainer', losesData: true },
      description: 'It gets no time to save its work. Stop it instead when it still answers.',
      response: z.object(dockerContainerChangeSchema.shape)
    },
    ({ params }) => actionData(killPlatformContainerAction(refOf(params)))
  ),
  docker.patch(
    `${path}/name`,
    'Rename a container',
    {
      assistant: { rule: 'docker.write', name: 'docker.renameContainer', workflow: { heldMachine: 'ends' } },
      body: z.strictObject(renameDockerContainerSchema.shape),
      response: z.object(dockerContainerChangeSchema.shape)
    },
    ({ params }, { name }) => actionData(renamePlatformContainerAction({ ...refOf(params), name }))
  ),
  docker.post(
    `${path}/edits`,
    'Edit a container',
    {
      assistant: {
        rule: 'docker.write',
        name: 'docker.editContainer',
        workflow: { done: containerJob, heldMachine: 'again' },
        losesData: true
      },
      description: `Replaces the container by a new one with the same name, or puts the old one back when that does not start. ${losesFiles} ${changeNotes} Answers at once with the id of a job. Read the job to follow it.`,
      body: z.strictObject({
        changes,
        acceptNewImage: startContainerEditSchema.shape.acceptNewImage.default(false)
      }),
      response: z.object(startedContainerUpdateSchema.shape),
      status: 202
    },
    ({ params }, edit) => actionData(editPlatformContainerAction({ ...refOf(params), ...edit }))
  ),
  docker.post(
    `${path}/copies`,
    'Make a second container with the settings of another',
    {
      assistant: {
        rule: 'docker.write',
        name: 'docker.copyContainer',
        workflow: {
          done: 'at-once',
          creates: {
            output: 'container',
            undo: { uses: 'rebroid.docker.removeContainer', field: 'container', with: { force: true } }
          }
        },
        also: { start: 'docker.power' }
      },
      description: `Both use the same named volumes and folders of the host, which can damage the data of a program such as a database. Give the copy other ports. ${changeNotes}`,
      body: z.strictObject({
        name: copyContainerSchema.shape.name,
        start: z.boolean().default(false),
        changes: changes.default({}),
        acceptNewImage: copyContainerSchema.shape.acceptNewImage.default(false)
      }),
      response: z.object(containerCopySchema.shape),
      status: 201
    },
    ({ params }, copy) => actionData(copyPlatformContainerAction({ ...refOf(params), ...copy }))
  ),
  docker.post(
    '/docker/container-update-checks',
    'Ask the registries for newer images of the containers',
    {
      assistant: { rule: 'docker.update', name: 'docker.checkContainerUpdates' },
      description:
        'Can take a minute and a half. Downloads and restarts nothing. The list of containers shows the result.',
      response: updateCheck
    },
    // It goes on without the caller, so that the same key gets its answer later.
    () => checkContainerUpdates()
  ),
  docker.post(
    `${path}/updates`,
    'Update a container to the newest image of the same name',
    {
      assistant: {
        rule: 'docker.update',
        name: 'docker.updateContainer',
        workflow: { done: containerJob, heldMachine: 'again' },
        losesData: true
      },
      description: `Downloads the image and replaces the container, with the same settings, networks and volumes, or puts the old one back when the new one does not work. ${losesFiles} Answers at once with the id of a job. Read the job to follow it.`,
      response: z.object(startedContainerUpdateSchema.shape),
      status: 202
    },
    ({ params }) => actionData(oneResult(startPlatformContainerUpdatesAction([refOf(params)])))
  ),
  docker.get(
    '/docker/hosts/{hostId}/container-jobs/{jobId}',
    'Read how an update or an edit of a container goes',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getContainerJob',
        workflow: { rare: true },
        short: ['name', 'image', 'phase', 'message']
      },
      response: z.object(containerUpdateSchema.shape)
    },
    ({ params: { hostId, jobId }, request }) => readContainerUpdate({ hostId, jobId }, request.signal)
  ),
  docker.delete(
    path,
    'Remove a container',
    {
      assistant: {
        rule: 'docker.remove',
        name: 'docker.removeContainer',
        workflow: { heldMachine: 'ends' },
        losesData: true
      },
      description: 'Files written inside it, outside its volumes, are gone for good. Its volumes stay.',
      body: z.strictObject({ force: z.boolean().default(false).describe('Also while it runs.') }).optional(),
      response: z.object(dockerRemovalSchema.shape)
    },
    ({ params }, body) => actionData(removePlatformContainerAction({ ...refOf(params), force: body?.force ?? false }))
  )
]
