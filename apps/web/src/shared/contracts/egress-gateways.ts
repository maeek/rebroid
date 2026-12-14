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
export type EgressGatewayAttachPlan = OrchestratorApiSchemas['EgressGatewayAttachPlanDto']
export type EgressGatewayAttachResult = OrchestratorApiSchemas['EgressGatewayAttachResultDto']
export type AttachEgressGatewayInput = OrchestratorApiSchemas['AttachEgressGatewayDto']
export type RebuildEgressGatewayInput = OrchestratorApiSchemas['RebuildEgressGatewayDto']

/**
 * How an attach or rebuild ended: `done` with what Rebroid did, or `restart-needed` when only a restart of the
 * VPN container can finish it; `message` then says why, and the tunnel's routes are as they were.
 */
export type EgressGatewayAttachOutcome =
  { status: 'done'; result: EgressGatewayAttachResult } | { status: 'restart-needed'; message: string }

/** A device the orchestrator names when it refuses a change because the device uses a gateway. */
export type EgressRoutedDevice = { id: string; name: string }

export type EgressGatewayOption = { id: string; name: string; state: EgressGatewayState }
