'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { machineStorageQueryKey } from './use-machine-storage'

/**
 * Runs one storage action at a time. A success reads the storage again and says so in a toast. A failure is kept for
 * the dialog that started it, or is a toast with the title `failed` for an action taken in place.
 */
export const useStorageMutation = (hostId: string, uuid: string) => {
  const queryClient = useQueryClient()
  const { run, pending, failure: kept, clearFailure } = useAction()
  return {
    pending,
    failure: kept,
    clearFailure,
    /** `fallback` is the text of a failure that brings none. */
    run: <T>(
      action: () => Promise<ActionResult<T>>,
      done: (data: T) => string | null,
      failure: { failed?: string; fallback?: string } = {}
    ) =>
      run(async () => {
        const result = await action()
        // Also after a refusal, which may mean that the storage changed meanwhile.
        await queryClient.invalidateQueries({ queryKey: machineStorageQueryKey(hostId, uuid) })
        const title = done(unwrapActionResult(result))
        if (title) toast({ title, variant: 'success' })
      }, failure)
  }
}

export type StorageMutation = ReturnType<typeof useStorageMutation>
