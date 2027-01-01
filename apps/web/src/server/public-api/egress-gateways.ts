import {
  attachEgressGatewaySchema,
  createEgressGatewaySchema,
  egressGatewayAttachPlanSchema,
  egressGatewayAttachResultSchema,
  egressGatewayCandidatesSchema,
  egressGatewayExitIpTestSchema,
  egressGatewayListSchema,
  egressGatewaySchema,
  rebuildEgressGatewaySchema,
  updateEgressGatewaySchema
} from '@rebroid/core/contracts/egress-gateways'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  attachEgressGatewayAction,
  createEgressGatewayAction,
  deleteEgressGatewayAction,
  getEgressGatewayAttachPlanAction,
  listEgressGatewayCandidatesAction,
  listEgressGatewaysAction,
  rebuildEgressGatewayAction,
  testEgressGatewayAction,
  updateEgressGatewayAction
} from '@/server/orchestrator/egress-gateways/actions'
import { hasText, searchFilter } from './list-page'
import { besidesPlatform, resource } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'
import type { EgressGatewayAttachOutcome } from '@/shared/contracts/egress-gateways'

const gatewayView = z.object(egressGatewaySchema.shape)
const attachView = z.union([
  z.object({ status: z.literal('done'), ...egressGatewayAttachResultSchema.shape }),
  z.object({
    status: z
      .literal('restart-needed')
      .describe('Nothing changed, because only a restart of the VPN container can attach it.')
  })
])
const attachAnswer = (outcome: EgressGatewayAttachOutcome) =>
  outcome.status === 'done' ? { status: outcome.status, ...outcome.result } : outcome

const restarts = 'Restarts the VPN container and every container that shares its network'

const candidatesQuery = z.object({ search: searchFilter('Part of the name or the image.') })

const platform = resource('platform:read', 'platform:write', besidesPlatform)

export const egressGatewayOperations = [
  platform.get(
    '/egress-gateways',
    'List egress gateways',
    {
      assistant: {
        rule: 'admin.read',
        name: 'egressGateway.list',
        workflow: { lists: { gateways: 'egress-gateway' } },
        short: [
          'availability',
          'gateways.id',
          'gateways.name',
          'gateways.containerName',
          'gateways.state',
          'gateways.stateReason',
          'gateways.problem',
          'gateways.lastExitIp',
          'gateways.deviceCount'
        ]
      },
      description: 'The VPN containers that devices and workspaces can be routed through.',
      response: z.object(egressGatewayListSchema.shape)
    },
    () => resultOf(listEgressGatewaysAction())
  ),
  platform.get(
    '/egress-gateways/candidates',
    'List containers that can be an egress gateway',
    {
      assistant: {
        rule: 'admin.read',
        name: 'egressGateway.listCandidates',
        workflow: { not: 'helps-writing' },
        short: ['containers.name', 'containers.image']
      },
      query: candidatesQuery,
      response: z.object(egressGatewayCandidatesSchema.shape)
    },
    async ({ url }) => {
      const { search } = parseRouteQuery(url, candidatesQuery, 'Invalid container filter.')
      const { containers } = await resultOf(listEgressGatewayCandidatesAction())
      return { containers: containers.filter(({ name, image }) => hasText(search, name, image)) }
    }
  ),
  platform.post(
    '/egress-gateways',
    'Add an egress gateway',
    {
      assistant: {
        rule: 'admin.settings',
        name: 'egressGateway.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'gateway', undo: { uses: 'rebroid.egressGateway.delete', field: 'gateway', with: {} } }
        },
        also: { keepAttached: 'docker.power' }
      },
      description: 'Attaches a network to a VPN container that runs already, so that devices can be routed through it.',
      body: z.strictObject(createEgressGatewaySchema.shape),
      response: gatewayView,
      status: 201
    },
    (_, body) => resultOf(createEgressGatewayAction(body))
  ),
  platform.patch(
    '/egress-gateways/{id}',
    'Rename an egress gateway or move it to another container',
    {
      assistant: { rule: 'admin.settings', name: 'egressGateway.update', also: { keepAttached: 'docker.power' } },
      body: z.strictObject(updateEgressGatewaySchema.shape),
      response: gatewayView
    },
    ({ params }, body) => resultOf(updateEgressGatewayAction(params.id, body))
  ),
  platform.delete(
    '/egress-gateways/{id}',
    'Delete an egress gateway',
    {
      assistant: { rule: 'admin.delete', name: 'egressGateway.delete', losesData: true },
      description: 'The VPN container stays. A gateway that something is routed through cannot be deleted.',
      response: done
    },
    ({ params }) => doneAfter(deleteEgressGatewayAction(params.id))
  ),
  platform.post(
    '/egress-gateways/{id}/test',
    'Read the public IP address of an egress gateway',
    {
      assistant: { rule: 'admin.settings', name: 'egressGateway.test' },
      description: 'Asks a service on the internet through the tunnel.',
      response: z.object(egressGatewayExitIpTestSchema.shape)
    },
    ({ params }) => resultOf(testEgressGatewayAction(params.id))
  ),
  platform.get(
    '/egress-gateways/{id}/attach-plan',
    'Read what attaching an egress gateway would restart',
    {
      assistant: {
        rule: 'admin.read',
        name: 'egressGateway.getAttachPlan',
        workflow: { not: 'helps-writing' },
        short: [
          'containerName',
          'containerFound',
          'dependents.name',
          'dependents.running',
          'egressNetworkName',
          'networkProblem'
        ]
      },
      response: z.object(
        egressGatewayAttachPlanSchema.pick({
          containerName: true,
          containerFound: true,
          dependents: true,
          egressNetworkName: true,
          networkProblem: true
        }).shape
      )
    },
    ({ params }) => resultOf(getEgressGatewayAttachPlanAction(params.id))
  ),
  platform.post(
    '/egress-gateways/{id}/attach',
    'Attach the VPN container of an egress gateway again',
    {
      assistant: [
        {
          rule: 'admin.settings',
          name: 'egressGateway.attach',
          also: { keepAttached: 'docker.power' },
          when: { restart: false }
        },
        {
          rule: 'docker.power',
          name: 'egressGateway.attachWithRestart',
          when: { restart: true },
          also: { restart: 'admin.settings' },
          losesData: true,
          description: restarts
        }
      ],
      body: z.strictObject(attachEgressGatewaySchema.shape),
      response: attachView
    },
    async ({ params }, body) => attachAnswer(await resultOf(attachEgressGatewayAction(params.id, body)))
  ),
  platform.post(
    '/egress-gateways/{id}/rebuild',
    'Create the network and the router of an egress gateway again',
    {
      assistant: [
        {
          rule: 'admin.settings',
          name: 'egressGateway.rebuild',
          workflow: { rare: true },
          when: { allowRestart: false }
        },
        {
          rule: 'docker.power',
          name: 'egressGateway.rebuildWithRestart',
          workflow: { rare: true },
          when: { allowRestart: true },
          also: { allowRestart: 'admin.settings' },
          losesData: true,
          description: `${restarts} if there is no other way`
        }
      ],
      body: z.strictObject(rebuildEgressGatewaySchema.shape),
      response: attachView
    },
    async ({ params }, body) => attachAnswer(await resultOf(rebuildEgressGatewayAction(params.id, body)))
  )
]
