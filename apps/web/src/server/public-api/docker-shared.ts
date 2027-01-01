import { imageUpdateCheckSchema } from '@rebroid/core/contracts/docker'
import 'server-only'
import { z } from 'zod'
import { requireFeature } from '@/server/orchestrator/features'
import { dockerHostId } from '@/server/orchestrator/platform/action-input'
import { containerProject } from '@/shared/model/platform/container-status'
import { maskVariable } from '@/shared/model/secret-values'
import { listPageOf, listPageQuery, pageOfList } from './list-page'
import { resource, scopedMethod } from './operation'
import type { DockerInventory, DockerResourceRef, OnDockerHost } from '@/shared/contracts/platform'

type Method = ReturnType<typeof scopedMethod>

/** An operation that is there only while Docker is on. Most reads and actions of the console leave that to its pages. */
export const whileDockerIsOn =
  (method: Method): Method =>
  (path, summary, contract, handle) =>
    method(path, summary, contract, async (context, body) => {
      await requireFeature('feature.docker', 'api')
      return handle(context, body)
    })

const { get, post, patch, delete: remove } = resource('docker:read', 'docker:write')

export const docker = {
  get: whileDockerIsOn(get),
  post: whileDockerIsOn(post),
  patch: whileDockerIsOn(patch),
  delete: whileDockerIsOn(remove)
}

export const refOf = ({ hostId, id }: Record<string, string>): DockerResourceRef => ({ hostId, id })

export const onHost = {
  hostId: z.string().describe('`local` for the host Rebroid runs on.'),
  hostName: z.string()
}

export const belongsToRebroid = z
  .boolean()
  .describe('It is part of Rebroid or of one of its machines, or is left of one. An API token cannot change it here.')

type Labels = Record<string, string>

/** Only says so. The orchestrator decides, and refuses more than the labels show. */
export const isOfRebroid = ({ labels, ownService }: { labels: Labels; ownService?: boolean }) =>
  ownService === true || Object.keys(labels).some(name => name.startsWith('com.rebroid.'))

export const project = z.string().nullable().describe('The Docker Compose project it belongs to.')
export const projectOf = containerProject

export const maskedValues = (values: Labels) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, maskVariable(name, value)]))

export const maskedVariables = (variables: { name: string; value: string }[]) =>
  variables.map(({ name, value }) => ({ name, value: maskVariable(name, value) }))

export const masked = 'Values that look like secrets are covered with dots.'

export const inventoryQuery = listPageQuery.extend({
  hostId: dockerHostId.optional().describe('Only of this Docker host. `local` is the one Rebroid runs on.'),
  search: z.string().trim().max(255).optional().describe('Part of a name.')
})

const unavailableHosts = z
  .array(z.object({ id: z.string(), name: z.string(), reason: z.string().nullable() }))
  .describe('Hosts that did not answer. What they have is missing here.')

export const updateCheck = z.object({ ...imageUpdateCheckSchema.shape, unavailableHosts })

export const inventoryOf = <Item extends z.ZodType>(item: Item) =>
  z.object({
    ...listPageOf(item),
    unavailableHosts
  })

type InventoryQuery = z.output<typeof inventoryQuery>

/** A page of what every host lists. `names` are what a search looks in, the first of them its name. */
export const inventoryPage = <Row, Item>(
  { rows, unavailableHosts: away }: DockerInventory<Row>,
  query: InventoryQuery,
  {
    names,
    keep = () => true,
    view
  }: {
    names: (row: Row) => string[]
    keep?: (row: Row) => boolean
    view: (row: OnDockerHost<Row>) => Item
  }
) => {
  const wanted = query.search?.toLowerCase()
  const found = rows
    .filter(
      row =>
        (query.hostId === undefined || row.hostId === query.hostId) &&
        (!wanted || names(row).some(name => name.toLowerCase().includes(wanted))) &&
        keep(row)
    )
    .toSorted(
      (left, right) =>
        (names(left)[0] ?? '').localeCompare(names(right)[0] ?? '') || left.hostId.localeCompare(right.hostId)
    )
  return {
    ...pageOfList(found.map(view), query),
    unavailableHosts: away.filter(({ id }) => !query.hostId || id === query.hostId)
  }
}

export const relatedContainer = z.object({ id: z.string(), name: z.string(), state: z.string() })

export const relatedContainerOf = ({
  id,
  shortId,
  names,
  state
}: {
  id: string
  shortId: string
  names: string[]
  state: string
}) => ({
  id,
  name: names[0] ?? shortId,
  state
})
