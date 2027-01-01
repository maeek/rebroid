import { AsyncLocalStorage } from 'node:async_hooks'
import 'server-only'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

/**
 * The account that an operation runs for. Only the public API and the MCP server set it, after they verified a token
 * and its scope. What needs an interactive sign-in reads the browser session and never this.
 */
export type OperationActor = {
  ownerUserId: string
  isPlatformAdmin: boolean
  permissions: PermissionMap
  quotas: ResourceQuota
  /** The API token that a request came with. Never set for a browser session. */
  tokenId?: string
  /** What that token may do. The dispatcher checked the scope of the operation, but not what a machine needs besides. */
  scopes?: readonly ApiTokenScope[]
}

const operationActor = new AsyncLocalStorage<OperationActor>()

export const withOperationActor = <T>(actor: OperationActor, operation: () => Promise<T>) =>
  operationActor.run(actor, operation)

export const currentOperationActor = () => operationActor.getStore()
