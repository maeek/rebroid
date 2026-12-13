import {
  createEgressGatewayAction,
  deleteEgressGatewayAction,
  listEgressGatewayCandidatesAction,
  listEgressGatewaysAction,
  testEgressGatewayAction,
  updateEgressGatewayAction
} from '@/server/orchestrator/egress-gateways/actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type {
  CreateEgressGatewayInput,
  EgressGateway,
  EgressGatewayCandidates,
  EgressGatewayExitIpTest,
  EgressGatewayList,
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
}

export const egressGatewaysServerApi: EgressGatewaysApi = {
  list: listEgressGatewaysAction,
  candidates: listEgressGatewayCandidatesAction,
  create: createEgressGatewayAction,
  update: updateEgressGatewayAction,
  remove: deleteEgressGatewayAction,
  test: testEgressGatewayAction
}
