import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type EgressGateway = OrchestratorApiSchemas['EgressGatewayDto']
export type EgressGatewayState = EgressGateway['state']
export type EgressGatewaysAvailability = OrchestratorApiSchemas['EgressGatewaysAvailabilityDto']
export type EgressGatewayList = OrchestratorApiSchemas['EgressGatewayListDto']
export type EgressGatewayCandidate = OrchestratorApiSchemas['EgressGatewayCandidateDto']
export type EgressGatewayCandidates = OrchestratorApiSchemas['EgressGatewayCandidatesDto']
export type CreateEgressGatewayInput = OrchestratorApiSchemas['CreateEgressGatewayDto']
export type UpdateEgressGatewayInput = OrchestratorApiSchemas['UpdateEgressGatewayDto']
export type EgressGatewayExitIpTest = OrchestratorApiSchemas['EgressGatewayExitIpTestDto']
/** The parts of the orchestrator's attach plan the attach dialog shows. */
export type EgressGatewayAttachPlan = Pick<
  OrchestratorApiSchemas['EgressGatewayAttachPlanDto'],
  'containerName' | 'containerFound' | 'dependents' | 'egressNetworkName' | 'networkProblem'
>
export type EgressGatewayAttachResult = OrchestratorApiSchemas['EgressGatewayAttachResultDto']
export type AttachEgressGatewayInput = OrchestratorApiSchemas['AttachEgressGatewayDto']
export type RebuildEgressGatewayInput = OrchestratorApiSchemas['RebuildEgressGatewayDto']

/**
 * How an attach or rebuild ended: `done` with what Rebroid did, or `restart-needed` when only a restart of the
 * VPN container can finish it; the tunnel's routes are then as they were. The orchestrator's refusal can quote
 * Docker, so it does not reach the browser.
 */
export type EgressGatewayAttachOutcome =
  { status: 'done'; result: EgressGatewayAttachResult } | { status: 'restart-needed' }

/** A device the orchestrator names when it refuses a change because the device uses a gateway. */
export type EgressRoutedDevice = { id: string; name: string }

export type EgressGatewayOption = { id: string; name: string; state: EgressGatewayState }
