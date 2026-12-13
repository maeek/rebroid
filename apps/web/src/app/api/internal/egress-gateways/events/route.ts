import { hasInternalSecret } from '@/server/auth/internal-secret'
import { parseEgressGatewayEvent, recordEgressGatewayEvent } from '@/server/orchestrator/egress-gateways/events'

/** The orchestrator reports here gateway events the audit log records, such as a replaced VPN container. */
export const POST = async (request: Request) => {
  const headers = { 'Cache-Control': 'no-store' }
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401, headers })

  const event = parseEgressGatewayEvent(await request.json().catch(() => null))
  if (!event) return new Response(null, { status: 400, headers })

  recordEgressGatewayEvent(event)
  return new Response(null, { status: 204, headers })
}
