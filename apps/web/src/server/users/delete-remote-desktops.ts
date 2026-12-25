import 'server-only'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import type { RemoveRemoteDesktopOwners } from '@rebroid/core/contracts/remote-desktops'

const maxOwnersPerRequest = 256

/** Deletes the remote desktops of deleted accounts. They belong to one account, so nobody else would use them. */
export const deleteRemoteDesktopsOfUsers = async (userIds: readonly string[], signal?: AbortSignal) => {
  const owners = [...new Set(userIds)]
  for (let start = 0; start < owners.length; start += maxOwnersPerRequest) {
    signal?.throwIfAborted()
    const input: RemoveRemoteDesktopOwners = { ownerUserIds: owners.slice(start, start + maxOwnersPerRequest) }
    await jsonRequestVoid('/remote-desktops/owners/delete', 'POST', input, { signal })
  }
}
