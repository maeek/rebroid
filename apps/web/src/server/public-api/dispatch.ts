import 'server-only'
import { toActionError } from '@/server/actions/safe-action'
import { recordAuditEvent } from '@/server/audit/events'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { withOperationActor } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOptionalRouteJson } from '@/server/http/route-input'
import { getRequestId } from '@/server/observability/request-id'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { tokenMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { assertAssistantOperation, assertScopesBesides } from './assistant-rule'
import { errorResponse } from './error-response'
import { publicOperations } from './registry'
import { requestedMachine } from './target-input'
import type { ApiTokenActor } from '@/server/auth/api-tokens'

type Actor = ApiTokenActor
type Operation = (typeof publicOperations)[number]

const auditRequest = (actor: Actor, op: Operation, details: Record<string, unknown>, outcome?: 'failure') =>
  recordAuditEvent({
    actorUserId: actor.ownerUserId,
    category: 'api',
    action: 'api.request',
    resourceType: 'api_access',
    resourceId: actor.tokenId,
    ...(outcome && { outcome }),
    details: { operation: op.method + ' ' + op.path, ...details }
  })

/** What the request names in its path. `targetId` is what the log calls a single id. */
const about = ({ id: targetId, ...others }: Record<string, string>) => ({ targetId, ...others })

export async function dispatchPublicRequest(request: Request, parts: string[]) {
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const headers = new Headers({ 'x-request-id': requestId, 'cache-control': 'no-store' })
  let named: ReturnType<typeof auditedTarget> | undefined
  let auditRefusal: ((reason: string) => void) | undefined
  try {
    const matches = publicOperations.flatMap(op => {
      const params = op.match(parts)
      return params ? [{ op, params }] : []
    })
    const selected = matches.find(({ op }) => op.method === request.method)
    if (!selected) {
      if (matches.length) headers.set('allow', matches.map(({ op }) => op.method).join(', '))
      throw new PublicActionError('Unknown API operation.', { code: 'not_found', status: matches.length ? 405 : 404 })
    }
    const { op, params } = selected
    let actor = authenticateApiToken(request, op.scope)
    assertScopesBesides(actor.scopes, op)
    if (request.headers.has('cookie'))
      throw new PublicActionError('Send the bearer token without browser cookies.', { code: 'forbidden', status: 403 })
    if (!consumeRateLimit('api:' + actor.tokenId, 600, 60_000))
      throw new PublicActionError('Too many API requests.', { code: 'rate_limited', status: 429 })
    const input = op.multipart ? undefined : await readOptionalRouteJson(request)
    if (input !== undefined) actor = authenticateApiToken(request, op.scope)
    const machine = op.method === 'GET' ? undefined : requestedMachine(input)
    // A token without the scope is refused for every machine, which says nothing about the one it named.
    if (machine && tokenMayUseKind(actor, machine.kind)) {
      named = auditedTarget(machine)
      auditRefusal = reason => auditRequest(actor, op, { requestId, ...about(params), reason, ...named }, 'failure')
    }
    assertAssistantOperation(actor, op, input)
    const ctx = { actor, params, request, requestId, url: new URL(request.url) }
    const result = await withOperationActor(actor, () => op.execute(ctx, input))
    if (op.method !== 'GET') auditRequest(actor, op, { requestId, ...about(params), ...named })
    if (
      op.path === '/workflows/{id}/runs' &&
      result &&
      typeof result === 'object' &&
      'id' in result &&
      typeof result.id === 'string'
    )
      headers.set('location', '/api/public/v1/runs/' + encodeURIComponent(result.id))
    return Response.json(result ?? null, { status: op.status ?? 200, headers })
  } catch (error) {
    const safe = toActionError(error, requestId)
    auditRefusal?.(safe.message)
    return errorResponse(safe, requestId, headers)
  }
}
