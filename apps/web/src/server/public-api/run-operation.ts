import 'server-only'
import { z } from 'zod'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { withOperationActor, type OperationActor } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAssistantOperation, assertScopesBesides } from './assistant-rule'
import type { NamedAction } from './named-actions'

/**
 * Runs an action of the public API for an AI assistant or a step of a workflow, past the same checks as a request of a
 * script: the scope, the rules, the form of the body, and then those of the action itself.
 */

export type OperationInput = {
  params: Readonly<Record<string, string>>
  query?: Readonly<Record<string, string | number | boolean>>
  body?: unknown
}

/** The body with what the name of the action says. Undefined when nothing was sent. */
export const wholeBody = ({ op, when }: NamedAction, sent: Record<string, unknown> | undefined) =>
  op.body && (sent || when) ? { ...sent, ...when } : undefined

/** What the token and the rules for assistants say about the action, before anything is looked up. */
export const assertMayRun = ({ op }: NamedAction, actor: OperationActor, body: unknown) => {
  const { ownerUserId, tokenId, scopes } = actor
  if (tokenId !== undefined) {
    if (!scopes?.includes(op.scope))
      throw new PublicActionError(`This token needs the scope ${op.scope}.`, { code: 'forbidden', status: 403 })
    // The owner may have lost the right to give the scope since the token was made.
    reauthorizeApiToken(ownerUserId, tokenId, op.scope)
  }
  assertScopesBesides(scopes, op)
  assertAssistantOperation(actor, op, body)
}

/** Runs an action that was checked. What it may do to what it names is checked by the action. */
export const executeAction = (
  { op }: NamedAction,
  { params, query = {}, body }: OperationInput,
  actor: OperationActor,
  signal?: AbortSignal
): Promise<unknown> => {
  const parts = op.path
    .slice(1)
    .split('/')
    .map(segment => (segment.startsWith('{') ? params[segment.slice(1, -1)] : segment))
  const matched = op.match(parts)
  if (!matched)
    throw new PublicActionError(
      'A param is no id or name that this action takes: letters, digits, and dots, dashes, colons and _.',
      { code: 'validation', status: 400 }
    )
  const url = new URL(`http://rebroid.invalid/api/public/v1/${parts.map(encodeURIComponent).join('/')}`)
  for (const [field, value] of Object.entries(query)) url.searchParams.set(field, String(value))
  const request = new Request(url, { method: op.method, signal })
  const context = { actor, params: matched, request, url, requestId: crypto.randomUUID() }
  return withOperationActor(actor, () => op.execute(context, body))
}

/** Refuses a body with what is wrong in it, which the operation itself does not say. */
const assertBody = ({ op }: NamedAction, body: unknown) => {
  const checked = op.body?.safeParse(body)
  if (!checked || checked.success) return
  const issues = checked.error.issues
    .slice(0, 3)
    .map(({ path, message }) => `${z.core.toDotPath([...path]) || 'body'}: ${message}`)
  throw new PublicActionError(issues.join('. '), { code: 'validation', status: 400 })
}

export const runNamedAction = async (
  action: NamedAction,
  input: OperationInput,
  actor: OperationActor,
  signal?: AbortSignal
): Promise<unknown> => {
  const body = wholeBody(action, input.body as Record<string, unknown> | undefined)
  assertMayRun(action, actor, body)
  assertBody(action, body)
  return executeAction(action, { ...input, body }, actor, signal)
}
