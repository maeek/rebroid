import type {
  EgressGateway,
  EgressGatewayAttachPlan as OrchestratorAttachPlan,
  EgressGatewayAttachResult
} from '@rebroid/core/contracts/egress-gateways'

export type {
  AttachEgressGateway as AttachEgressGatewayInput,
  CreateEgressGateway as CreateEgressGatewayInput,
  EgressGateway,
  EgressGatewayAttachResult,
  EgressGatewayCandidate,
  EgressGatewayCandidates,
  EgressGatewayExitIpTest,
  EgressGatewayList,
  RebuildEgressGateway as RebuildEgressGatewayInput,
  UpdateEgressGateway as UpdateEgressGatewayInput
} from '@rebroid/core/contracts/egress-gateways'
export type EgressGatewayState = EgressGateway['state']
/** The parts of the orchestrator's attach plan the attach dialog shows. */
export type EgressGatewayAttachPlan = Pick<
  OrchestratorAttachPlan,
  'containerName' | 'containerFound' | 'dependents' | 'egressNetworkName' | 'networkProblem'
>

/**
 * How an attach or rebuild ended: `done` with what Rebroid did, or `restart-needed` when only a restart of the
 * VPN container can finish it; the tunnel's routes are then as they were. The orchestrator's refusal can quote
 * Docker, so it does not reach the browser.
 */
export type EgressGatewayAttachOutcome =
  { status: 'done'; result: EgressGatewayAttachResult } | { status: 'restart-needed' }

/** What besides an Android device can use a gateway. */
export const egressUserKinds = ['container', 'workspace'] as const

/** What the orchestrator names when it refuses a change because it uses a gateway: a device, unless it has a kind. */
export type EgressRoutedDevice = { id: string; name: string; kind?: (typeof egressUserKinds)[number] }

export type EgressGatewayOption = { id: string; name: string; state: EgressGatewayState }
