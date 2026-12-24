import 'server-only'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import type { ClearWorkspaceOwners } from '@rebroid/core/contracts/container-workspaces'

const maxOwnersPerRequest = 256

/** Removes deleted accounts as owner of their container workspaces. The workspaces stay, for administrators. */
export const clearContainerWorkspaceOwners = async (userIds: readonly string[], signal?: AbortSignal) => {
  const owners = [...new Set(userIds)]
  for (let start = 0; start < owners.length; start += maxOwnersPerRequest) {
    signal?.throwIfAborted()
    const input: ClearWorkspaceOwners = { ownerUserIds: owners.slice(start, start + maxOwnersPerRequest) }
    await jsonRequestVoid('/container-workspaces/owners/clear', 'POST', input, { signal })
  }
}
