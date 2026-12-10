import { AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER } from '@rebroid/automation-core/ai-run'
import { z } from 'zod'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { hasInternalSecret } from '@/server/auth/internal-secret'
import { authorizeAutomationExecution } from '@/server/automations/authorize-execution'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { openAppQuotaHeaders } from '@/server/orchestrator/applications/open-app-quota'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import type { AutomationDefinition } from '@rebroid/automation-core/definition'

const inputSchema = z
  .object({
    ownerUserId: z.string().min(1).max(200),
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
        'x-rebroid-max-open-apps': 'unlimited',
        ...openAppQuotaHeaders(maxOpenApps),
        'x-rebroid-allow-broad-egress': String(canUseInternet),
        ...(maxSessionSeconds != null && {
          'x-rebroid-max-session-seconds': String(Math.min(Math.ceil(maxSessionSeconds), Number.MAX_SAFE_INTEGER))
        }),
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
