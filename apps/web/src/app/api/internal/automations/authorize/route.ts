import { joinAssistantMarks } from '@rebroid/core/access/assistant-mark'
import { allowBroadEgressHeader, workspaceCallerHeaders } from '@rebroid/core/access/headers'
import { AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER } from '@rebroid/core/automation/ai-run'
import { runtimeQuotaHeaderValues, runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { hasInternalSecret } from '@/server/auth/internal-secret'
import { executionAuthorizationInput } from '@/server/automations/authorization-input'
import { authorizeAutomationExecution } from '@/server/automations/authorize-execution'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { StepPermissionError } from '@/server/orchestrator/automations/target-permissions'
import { OrchestratorRequestError } from '@/server/orchestrator/request'

export const POST = async (request: Request) => {
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401 })
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const input = executionAuthorizationInput.safeParse(await request.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400, headers: { 'x-request-id': requestId } })
  try {
    const { apiTokenId, assistant: madeBy, ...execution } = input.data
    // The scope for the kind of machine is checked with the rest of what the token may do.
    const token = apiTokenId ? reauthorizeApiToken(execution.ownerUserId, apiTokenId, 'runs:start') : undefined
    const assistant = joinAssistantMarks(token?.assistant, madeBy)
    const {
      maxOpenApps,
      maxSessionSeconds = null,
      canUseInternet,
      defaultAiCapabilities,
      groupIds
    } = await authorizeAutomationExecution({
      ...execution,
      ...(token && { token: { tokenId: token.tokenId, scopes: token.scopes } }),
      ...(assistant && { assistant })
    })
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
        ...(groupIds && { [workspaceCallerHeaders.groups]: groupIds.join(',') }),
        ...(defaultAiCapabilities === undefined
          ? {}
          : { [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: defaultAiCapabilities.join(',') })
      }
    })
  } catch (error) {
    if (error instanceof StepPermissionError) {
      logger.warn('automation.authorization_rejected', { requestId, ...error.refusal })
      return Response.json(error.refusal, {
        status: 403,
        headers: { 'x-request-id': requestId }
      })
    }
    const denied =
      (error instanceof PublicActionError && ['forbidden', 'not_found', 'validation'].includes(error.code)) ||
      (error instanceof OrchestratorRequestError && [404, 409].includes(error.status))
    logger.warn(denied ? 'automation.authorization_rejected' : 'automation.authorization_unavailable', { requestId })
    return new Response(null, { status: denied ? 403 : 503, headers: { 'x-request-id': requestId } })
  }
}
