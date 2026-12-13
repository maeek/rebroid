import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, request, requestVoid } from '../request'
import {
  egressGatewayCandidatesSchema,
  egressGatewayExitIpTestSchema,
  egressGatewayListSchema,
  egressGatewaySchema
} from './schemas'
import type { CreateEgressGatewayInput, UpdateEgressGatewayInput } from '@/shared/contracts/egress-gateways'

// Creating attaches the container and starts the adapter; testing makes an outbound request through the tunnel.
const slowMutationTimeoutMs = 60_000

const gatewayPath = (id: string) => `/egress-gateways/${encodePathSegment(id)}`

export const orchestratorEgressGatewaysClient = {
  list() {
    return emptyRequest('/egress-gateways', egressGatewayListSchema)
  },

  candidates() {
    return emptyRequest('/egress-gateways/candidates', egressGatewayCandidatesSchema)
  },

  create(input: CreateEgressGatewayInput) {
    return jsonRequest('/egress-gateways', 'POST', input, egressGatewaySchema, { timeoutMs: slowMutationTimeoutMs })
  },

  /** Moving to another container detaches the previous one and starts the adapter in the new one. */
  update(id: string, input: UpdateEgressGatewayInput) {
    return jsonRequest(gatewayPath(id), 'PATCH', input, egressGatewaySchema, { timeoutMs: slowMutationTimeoutMs })
  },

  remove(id: string) {
    return requestVoid(gatewayPath(id), { method: 'DELETE', timeoutMs: slowMutationTimeoutMs })
  },

  test(id: string) {
    return request(
      `${gatewayPath(id)}/test`,
      { method: 'POST', timeoutMs: slowMutationTimeoutMs },
      egressGatewayExitIpTestSchema
    )
  }
}
