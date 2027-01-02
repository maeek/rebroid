import { joinAssistantMarks } from '@rebroid/core/access/assistant-mark'
import 'server-only'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { forbiddenError } from '@/server/auth/permission-errors'
import { userService } from '@/server/auth/user'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { ActRequest } from '@rebroid/core/automation/management/act-contract'

export const workflowOf = ({ run, origin }: ActRequest): NonNullable<OperationActor['workflow']> => ({
  runId: run.id,
  workflowId: run.workflowId,
  workflowName: run.workflowName,
  stepId: run.stepId,
  trigger: origin.trigger
})

/**
 * The account that a management step acts for, read again for each step: what it lost since the step before counts at
 * once. A run that a token started has no more than that token.
 */
export const actorOfStep = async (request: ActRequest): Promise<OperationActor> => {
  const { ownerUserId, origin } = request
  const account = await userService.getUserById(ownerUserId)
  if (!account || account.disabled || account.passwordChangeRequired)
    throw forbiddenError('The account of this workflow cannot run it any more.')
  const token = origin.apiTokenId ? reauthorizeApiToken(ownerUserId, origin.apiTokenId, ...apiTokenScopes) : undefined
  const assistant = joinAssistantMarks(token?.assistant, origin.assistant)
  const actor: OperationActor = {
    ownerUserId,
    groupIds: account.groupIds,
    isPlatformAdmin: account.isPlatformAdmin,
    permissions: account.effectivePermissions,
    quotas: account.effectiveQuotas,
    ...(token && { tokenId: token.tokenId, scopes: token.scopes }),
    ...(assistant && { assistant }),
    workflow: workflowOf(request),
    changes: { sent: false, made: false }
  }
  assertAutomationPermission(actor, 'automations:run')
  // Who starts the run is not known, so the account has to be one that may set up such a webhook.
  if (origin.trigger === 'webhook') assertAutomationPermission(actor, 'automations:manage')
  return actor
}
