import {
  egressGatewayAttachPlanSchema,
  egressGatewayAttachResultSchema,
  egressGatewayCandidatesSchema,
  egressGatewayExitIpTestSchema,
  egressGatewayListSchema,
  egressGatewaySchema
} from '@rebroid/core/contracts/egress-gateways'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, request, requestVoid } from '../request'
import type {
  AttachEgressGatewayInput,
  CreateEgressGatewayInput,
  RebuildEgressGatewayInput,
  UpdateEgressGatewayInput
} from '@/shared/contracts/egress-gateways'

// Creating attaches the container and starts the adapter; testing makes an outbound request through the tunnel.
const slowMutationTimeoutMs = 60_000
// The orchestrator answers an attach or rebuild within 90 s and keeps going after.
const attachTimeoutMs = 120_000

const gatewayPath = (id: string) => `/egress-gateways/${encodePathSegment(id)}`

export const orchestratorEgressGatewaysClient = {
  list(signal?: AbortSignal) {
    return emptyRequest('/egress-gateways', egressGatewayListSchema, { signal })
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

  attachPlan(id: string) {
    return emptyRequest(`${gatewayPath(id)}/attach-plan`, egressGatewayAttachPlanSchema)
  },

  /** Adjusts the VPN tunnel's routes for a moment, or with `restart` restarts the container and its neighbours. */
  attach(id: string, input: AttachEgressGatewayInput) {
    return jsonRequest(`${gatewayPath(id)}/attach`, 'POST', input, egressGatewayAttachResultSchema, {
      timeoutMs: attachTimeoutMs
    })
  },

  rebuild(id: string, input: RebuildEgressGatewayInput) {
    return jsonRequest(`${gatewayPath(id)}/rebuild`, 'POST', input, egressGatewayAttachResultSchema, {
      timeoutMs: attachTimeoutMs
    })
  },

  test(id: string) {
    return request(
      `${gatewayPath(id)}/test`,
      { method: 'POST', timeoutMs: slowMutationTimeoutMs },
      egressGatewayExitIpTestSchema
    )
  }
}
