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
import type { ActionResult } from '@/shared/actions/action-result'
import type {
  AttachEgressGatewayInput,
  CreateEgressGatewayInput,
  EgressGateway,
  EgressGatewayAttachOutcome,
  EgressGatewayAttachPlan,
  EgressGatewayCandidates,
  EgressGatewayExitIpTest,
  EgressGatewayList,
  RebuildEgressGatewayInput,
  UpdateEgressGatewayInput
} from '@/shared/contracts/egress-gateways'

/** What the Egress gateways page asks of the server; the e2e fixture swaps in a local fake. */
export type EgressGatewaysApi = {
  list: () => Promise<ActionResult<EgressGatewayList>>
  candidates: () => Promise<ActionResult<EgressGatewayCandidates>>
  create: (input: CreateEgressGatewayInput) => Promise<ActionResult<EgressGateway>>
  update: (id: string, input: UpdateEgressGatewayInput) => Promise<ActionResult<EgressGateway>>
  remove: (id: string) => Promise<ActionResult<void>>
  test: (id: string) => Promise<ActionResult<EgressGatewayExitIpTest>>
  attachPlan: (id: string) => Promise<ActionResult<EgressGatewayAttachPlan>>
  attach: (id: string, input: AttachEgressGatewayInput) => Promise<ActionResult<EgressGatewayAttachOutcome>>
  rebuild: (id: string, input: RebuildEgressGatewayInput) => Promise<ActionResult<EgressGatewayAttachOutcome>>
}

export const egressGatewaysServerApi: EgressGatewaysApi = {
  list: listEgressGatewaysAction,
  candidates: listEgressGatewayCandidatesAction,
  create: createEgressGatewayAction,
  update: updateEgressGatewayAction,
  remove: deleteEgressGatewayAction,
  test: testEgressGatewayAction,
  attachPlan: getEgressGatewayAttachPlanAction,
  attach: attachEgressGatewayAction,
  rebuild: rebuildEgressGatewayAction
}
