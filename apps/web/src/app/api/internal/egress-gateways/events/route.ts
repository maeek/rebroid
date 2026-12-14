import { internalStatus, readInternalJson, runInternalRoute } from '@/server/http/internal-route'
import { parseEgressGatewayEvent, recordEgressGatewayEvent } from '@/server/orchestrator/egress-gateways/events'

/** The orchestrator reports here gateway events the audit log records, such as a replaced VPN container. */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseEgressGatewayEvent(await readInternalJson(request)),
    handle: event => {
      recordEgressGatewayEvent(event)
      return internalStatus(204)
    }
  })
