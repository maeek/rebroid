import { allowBroadEgressHeader } from '@rebroid/core/access/headers'
import { runtimeQuotaHeaderValues, runtimeQuotaHeaders } from '@rebroid/core/android/runtime-quota'
import { AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER } from '@rebroid/core/automation/ai-run'
import { z } from 'zod'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { hasInternalSecret } from '@/server/auth/internal-secret'
import { authorizeAutomationExecution } from '@/server/automations/authorize-execution'
import { PublicActionError } from '@/server/errors/public-action-error'
import { internalOwnerUserId } from '@/server/http/internal-route'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

const inputSchema = z
  .object({
    ownerUserId: internalOwnerUserId,
    targetDeviceId: z.string().min(1).max(200),
    webhook: z.literal(true).optional(),
    apiTokenId: z.uuid().optional(),
    attachmentId: z.uuid().optional(),
    command: z.string().max(120).optional(),
    definition: z.custom<AutomationDefinition>(value => Boolean(value && typeof value === 'object' && 'spec' in value)),
    profileMode: z.string().nullable().optional(),
    profileName: z.string().nullable().optional(),
    operation: z.enum(['attach', 'start', 'connect'])
  })
  .strict()

export const POST = async (request: Request) => {
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401 })
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const input = inputSchema.safeParse(await request.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400, headers: { 'x-request-id': requestId } })
  try {
    if (input.data.apiTokenId) reauthorizeApiToken(input.data.ownerUserId, input.data.apiTokenId, 'runs:start')
    const authorized = await authorizeAutomationExecution(input.data)
    const { maxOpenApps, canUseInternet, defaultAiCapabilities } = authorized
    const maxSessionSeconds = 'maxSessionSeconds' in authorized ? authorized.maxSessionSeconds : null
    if (defaultAiCapabilities !== undefined && request.headers.get(AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER) !== '1') {
      return new Response(null, { status: 503, headers: { 'x-request-id': requestId } })
    }
    return new Response(null, {
      status: 204,
      headers: {
        'x-request-id': requestId,
        [runtimeQuotaHeaders.maxOpenApps]: 'unlimited',
        ...runtimeQuotaHeaderValues({ maxOpenApps, maxSessionSeconds }),
        [allowBroadEgressHeader]: String(canUseInternet),
        ...(defaultAiCapabilities === undefined
          ? {}
          : { [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: defaultAiCapabilities.join(',') })
      }
    })
  } catch (error) {
    const denied =
      (error instanceof PublicActionError && ['forbidden', 'not_found', 'validation'].includes(error.code)) ||
      (error instanceof OrchestratorRequestError && [404, 409].includes(error.status))
    logger.warn(denied ? 'automation.authorization_rejected' : 'automation.authorization_unavailable', { requestId })
    return new Response(null, { status: denied ? 403 : 503, headers: { 'x-request-id': requestId } })
  }
}
