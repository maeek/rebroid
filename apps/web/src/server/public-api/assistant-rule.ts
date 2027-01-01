import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAssistantMay, type AssistantSubject } from '@/server/orchestrator/automations/assistant-rules'
import type { AssistantAction } from './operation'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

type WithActions = { assistant: AssistantAction | readonly AssistantAction[] }

const isList = (actions: WithActions['assistant']): actions is readonly AssistantAction[] => Array.isArray(actions)

export const assistantActionsOf = ({ assistant }: WithActions): readonly AssistantAction[] =>
  isList(assistant) ? assistant : [assistant]

const has = (input: unknown, [field, value]: [string, unknown]) =>
  typeof input === 'object' && input !== null && (input as Record<string, unknown>)[field] === value

type Scopes = readonly ApiTokenScope[]

/** True without a token, which alone has scopes. */
export const hasScopesBesides = (scopes: Scopes | undefined, { besides }: { besides?: Scopes }) =>
  !besides || !scopes || besides.some(scope => scopes.includes(scope))

/** Refuses a token whose scope for the operation is not enough alone. */
export const assertScopesBesides = (scopes: Scopes | undefined, op: { besides?: Scopes }) => {
  if (!hasScopesBesides(scopes, op))
    throw new PublicActionError(`This token also needs the scope ${op.besides?.join(' or ')}.`, {
      code: 'forbidden',
      status: 403
    })
}

/**
 * The rules of what a body asks an operation for. A body that is none of its actions needs all of them; the operation
 * then refuses it for its form.
 */
export const rulesOfOperation = (op: WithActions, input: unknown): AssistantRuleId[] => {
  const actions = assistantActionsOf(op)
  const meant = actions.filter(({ when = {} }) => Object.entries(when).every(field => has(input, field)))
  return (meant.length > 0 ? meant : actions).flatMap(({ rule, also = {} }) => [
    rule,
    ...Object.entries(also).flatMap(([field, other]) => (has(input, [field, true]) ? [other] : []))
  ])
}

/**
 * Holds the token of an assistant to what the administrator and its owner allow, also when it asks over the public
 * API, and a step of a workflow to the limits for what started it.
 */
export const assertAssistantOperation = (actor: AssistantSubject, op: WithActions, input: unknown) => {
  for (const rule of rulesOfOperation(op, input)) assertAssistantMay(actor, rule)
}
