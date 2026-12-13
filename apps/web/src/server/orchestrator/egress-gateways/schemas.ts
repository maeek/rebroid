import { z } from 'zod'
import { contractObject } from '../response-schema'
import type {
  EgressGateway,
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
  state: egressGatewayStateSchema,
  stateReason: z.string().nullable(),
  problem: z.enum(['route-conflict']).nullable(),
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
