import {
  connectNetworkContainerSchema,
  dockerNetworkConnectSchema,
  dockerNetworkDetachSchema,
  dockerNetworkSchema,
  dockerRemovalSchema
} from '@rebroid/core/contracts/docker'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { readPlatformNetworks } from '@/server/orchestrator/platform/inventory-reads'
import {
  connectPlatformNetworkContainerAction,
  detachPlatformNetworkContainerAction,
  getPlatformNetworkAction,
  removePlatformNetworkAction
} from '@/server/orchestrator/platform/network-actions'
import { readNetworkInspect } from '@/shared/model/platform/docker-inspect'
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
  refOf
} from './docker-shared'
import { actionData } from './operation'
import type { PlatformNetwork } from '@/shared/contracts/platform'

const fields = dockerNetworkSchema.shape
const networkFields = {
  id: fields.id,
  name: fields.name.describe('The other operations take it in place of the id.'),
  driver: fields.driver,
  scope: fields.scope,
  internal: fields.internal.describe('It has no way out.'),
  subnets: fields.subnets,
  gateways: fields.gateways,
  project,
  belongsToRebroid,
  containerCount: z.number()
}
const listed = z.object({ ...onHost, ...networkFields })

const maybeText = z.string().nullable()
const details = z.object({
  hostId: onHost.hostId,
  ...networkFields,
  createdAt: fields.createdAt,
  attachable: fields.attachable,
  labels: z.record(z.string(), z.string()),
  options: z.record(z.string(), z.string()),
  ipRanges: z.array(z.string()),
  enableIpv6: z.boolean().nullable(),
  containers: z.array(z.object({ id: z.string(), name: maybeText, ipv4Address: maybeText, ipv6Address: maybeText }))
})

const viewOf = (network: PlatformNetwork) => ({
  ...network,
  project: projectOf(network),
  belongsToRebroid: isOfRebroid(network),
  containerCount: network.containers.length
})

const path = '/docker/hosts/{hostId}/networks/{id}'

export const dockerNetworkOperations = [
  docker.get(
    '/docker/networks',
    'List the networks of all Docker hosts',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.listNetworks',
        workflow: { lists: { items: 'network' } },
        short: ['hostId', 'name', 'driver', 'subnets', 'internal', 'containerCount', 'project', 'belongsToRebroid']
      },
      query: inventoryQuery,
      response: inventoryOf(listed)
    },
    async ({ url }) =>
      inventoryPage(await readPlatformNetworks(), parseRouteQuery(url, inventoryQuery, 'Invalid network list query.'), {
        names: ({ name }) => [name],
        view: viewOf
      })
  ),
  docker.get(
    path,
    'Read a network with the containers on it',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getNetwork',
        workflow: { lists: { containers: 'container' } },
        short: [
          'name',
          'driver',
          'subnets',
          'internal',
          'project',
          'belongsToRebroid',
          'containers.name',
          'containers.ipv4Address'
        ]
      },
      response: details
    },
    async ({ params }) => {
      const { network, inspect } = await getPlatformNetworkAction(refOf(params))
      const { endpoints, options, ...facts } = readNetworkInspect(inspect)
      return {
        ...facts,
        ...viewOf(network),
        hostId: params.hostId,
        labels: maskedValues(network.labels),
        options: maskedValues(options),
        containers: endpoints
      }
    }
  ),
  docker.post(
    `${path}/containers`,
    'Connect a container to a network',
    {
      assistant: { rule: 'docker.write', name: 'docker.connectNetwork' },
      body: z.strictObject(connectNetworkContainerSchema.shape),
      response: z.object(dockerNetworkConnectSchema.shape)
    },
    ({ params }, connection) => actionData(connectPlatformNetworkContainerAction({ ...refOf(params), ...connection }))
  ),
  docker.delete(
    `${path}/containers/{containerId}`,
    'Detach a container from a network',
    {
      assistant: { rule: 'docker.write', name: 'docker.detachNetwork' },
      description: 'The container loses its connections there at once. It can be connected again.',
      response: z.object(dockerNetworkDetachSchema.shape)
    },
    ({ params }) =>
      actionData(detachPlatformNetworkContainerAction({ ...refOf(params), containerId: params.containerId }))
  ),
  docker.delete(
    path,
    'Remove a network',
    {
      assistant: { rule: 'docker.removeData', name: 'docker.removeNetwork', losesData: true },
      description: 'Only one without containers. Its addresses and options are gone.',
      response: z.object(dockerRemovalSchema.shape)
    },
    ({ params }) => actionData(removePlatformNetworkAction(refOf(params)))
  )
]
