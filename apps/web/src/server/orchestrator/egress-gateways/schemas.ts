import { z } from 'zod'
import { contractObject } from '../response-schema'
import type {
  EgressGateway,
  EgressGatewayAttachPlan,
  EgressGatewayAttachResult,
  EgressGatewayCandidate,
  EgressGatewayCandidates,
  EgressGatewayExitIpTest,
  EgressGatewayList,
  EgressGatewaysAvailability
} from '@/shared/contracts/egress-gateways'

export const egressGatewayStateSchema = z.enum([
  'connected',
  'reconnecting',
  'container-stopped',
  'tunnel-down',
  'setup-required',
  'failed'
])

export const egressGatewaySchema = contractObject<EgressGateway>()({
  id: z.string(),
  name: z.string(),
  sourceType: z.literal('container'),
  containerName: z.string(),
  containerId: z.string().nullable(),
  composeService: z.string().nullable(),
  composeNetworks: z.array(z.strictObject({ name: z.string(), external: z.boolean() })),
  keepAttached: z.boolean(),
  state: egressGatewayStateSchema,
  stateReason: z.string().nullable(),
  problem: z.enum(['route-conflict', 'routes-not-restored']).nullable(),
  egressNetworkName: z.string(),
  gatewayIp: z.string().nullable(),
  lastExitIp: z.string().nullable(),
  lastExitCountry: z.string().nullable(),
  lastTestedAt: z.string().nullable(),
  deviceCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string()
})

const availabilitySchema = contractObject<EgressGatewaysAvailability>()({
  available: z.boolean(),
  reason: z.string().nullable()
})

export const egressGatewayListSchema = contractObject<EgressGatewayList>()({
  availability: availabilitySchema,
  gateways: z.array(egressGatewaySchema)
})

const candidateSchema = contractObject<EgressGatewayCandidate>()({
  id: z.string(),
  name: z.string(),
  image: z.string(),
  state: z.string()
})

export const egressGatewayCandidatesSchema = contractObject<EgressGatewayCandidates>()({
  containers: z.array(candidateSchema)
})

export const egressGatewayExitIpTestSchema = contractObject<EgressGatewayExitIpTest>()({
  exitIp: z.string(),
  country: z.string().nullable(),
  testedAt: z.string()
})

export const egressGatewayAttachPlanSchema = contractObject<EgressGatewayAttachPlan>()({
  containerName: z.string(),
  containerFound: z.boolean(),
  containerRunning: z.boolean(),
  attached: z.boolean(),
  routeConflict: z.boolean(),
  dependents: z.array(z.strictObject({ id: z.string(), name: z.string(), running: z.boolean() })),
  egressNetworkName: z.string(),
  networkProblem: z.string().nullable()
})

export const egressGatewayAttachResultSchema = contractObject<EgressGatewayAttachResult>()({
  gateway: egressGatewaySchema,
  method: z.enum(['none', 'route-split', 'restart']),
  restarted: z.array(z.string()),
  notRestarted: z.array(z.strictObject({ name: z.string(), reason: z.string() }))
})
