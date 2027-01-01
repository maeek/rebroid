import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import type { AssistantAction } from './operation'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

type WithActions = { assistant: AssistantAction | readonly AssistantAction[] }

const isList = (actions: WithActions['assistant']): actions is readonly AssistantAction[] => Array.isArray(actions)

export const assistantActionsOf = ({ assistant }: WithActions): readonly AssistantAction[] =>
  isList(assistant) ? assistant : [assistant]

const has = (input: unknown, [field, value]: [string, unknown]) =>
  typeof input === 'object' && input !== null && (input as Record<string, unknown>)[field] === value

type Scopes = readonly ApiTokenScope[]

export const hasScopesBesides = (scopes: Scopes, { besides }: { besides?: Scopes }) =>
  !besides || besides.some(scope => scopes.includes(scope))

/** Refuses a token whose scope for the operation is not enough alone. */
export const assertScopesBesides = (scopes: Scopes, op: { besides?: Scopes }) => {
  if (!hasScopesBesides(scopes, op))
    throw new PublicActionError(`This token also needs the scope ${op.besides?.join(' or ')}.`, {
      code: 'forbidden',
      status: 403
    })
}

/**
 * Holds the token of an assistant to what the administrator and its owner allow, also when it asks over the public
 * API. A body that is none of the actions needs all of their rules; the operation then refuses it for its form.
 */
export const assertAssistantOperation = (actor: ApiTokenActor, op: WithActions, input: unknown) => {
  const actions = assistantActionsOf(op)
  const meant = actions.filter(({ when = {} }) => Object.entries(when).every(field => has(input, field)))
  for (const { rule, also = {} } of meant.length > 0 ? meant : actions) {
    assertAssistantMay(actor, rule)
    for (const [field, other] of Object.entries(also)) if (has(input, [field, true])) assertAssistantMay(actor, other)
  }
}
