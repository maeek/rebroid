import { actRequestSchema } from '@rebroid/core/automation/management/act-contract'
import { hasInternalSecret } from '@/server/auth/internal-secret'
import { actOnStep } from '@/server/automations/act/act-on-step'
import { streamActLines } from '@/server/automations/act/act-stream'
import { getRequestId } from '@/server/observability/request-id'

/** The orchestrator has a management step of a workflow done here, and reads how it goes line by line. */
export const POST = async (request: Request) => {
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401 })
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const input = actRequestSchema.safeParse(await request.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400, headers: { 'x-request-id': requestId } })
  return streamActLines((say, left) => actOnStep(input.data, { say, left, requestId }))
}
