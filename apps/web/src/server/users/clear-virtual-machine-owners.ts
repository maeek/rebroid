import 'server-only'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import type { ClearMachineOwners } from '@rebroid/core/virtual-machines/metadata'

const maxOwnersPerRequest = 256

/** Removes deleted accounts as owner of their virtual machines. Tags and notes stay. */
export const clearVirtualMachineOwners = async (userIds: readonly string[], signal?: AbortSignal) => {
  const owners = [...new Set(userIds)]
  for (let start = 0; start < owners.length; start += maxOwnersPerRequest) {
    signal?.throwIfAborted()
    const input: ClearMachineOwners = {
      ownerUserIds: owners.slice(start, start + maxOwnersPerRequest)
    }
    await jsonRequestVoid('/virtual-machines/owners/clear', 'POST', input, { signal })
  }
}
