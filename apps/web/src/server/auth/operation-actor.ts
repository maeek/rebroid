import { AsyncLocalStorage } from 'node:async_hooks'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'
import type { AssistantMark } from '@rebroid/core/access/assistant-mark'
import type { RunOrigin } from '@rebroid/core/automation/management/act-contract'

/**
 * The account that an operation runs for. The public API and the MCP server set it after they verified a token and its
 * scope, and a management step of a workflow after it read the account again. What needs an interactive sign-in reads
 * the browser session and never this.
 */
export type OperationActor = {
  ownerUserId: string
  /** The groups of the account, which decide its zones. */
  groupIds: readonly string[]
  isPlatformAdmin: boolean
  permissions: PermissionMap
  quotas: ResourceQuota
  /** The API token or the assistant that a request came with. Never set for a browser session. */
  tokenId?: string
  /** What that token may do. The dispatcher checked the scope of the operation, but not what a machine needs besides. */
  scopes?: readonly ApiTokenScope[]
  /** The AI assistants that act, or that wrote or started what acts now: it may do only what each of them may. */
  assistant?: AssistantMark
  /** The step of a workflow that acts. The audit log names it with everything that the step does. */
  workflow?: WorkflowOfActor
  /** Gets what the orchestrator was asked to change, for whoever has to know what a failure left behind. */
  changes?: OrchestratorChanges
}

/** Whether a change was sent to the orchestrator at all, and whether it confirmed one. */
type OrchestratorChanges = { sent: boolean; made: boolean }

export type WorkflowOfActor = {
  runId: string
  workflowId: string
  workflowName: string
  stepId: string
  trigger: RunOrigin['trigger']
}

/** For what only a client with a token of its own can do, such as send a file. */
export const requireToken = (actor: OperationActor) => {
  const { tokenId, scopes } = actor
  if (tokenId === undefined || scopes === undefined)
    throw new PublicActionError('This needs an API token.', { code: 'forbidden', status: 403 })
  return { ...actor, tokenId, scopes: [...scopes] }
}

const operationActor = new AsyncLocalStorage<OperationActor>()

export const withOperationActor = <T>(actor: OperationActor, operation: () => Promise<T>) =>
  operationActor.run(actor, operation)

export const currentOperationActor = () => operationActor.getStore()
