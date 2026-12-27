'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { machineStorageQueryKey } from './use-machine-storage'

/**
 * Runs one storage action at a time. A failure is kept for the dialog that started it; a success reads the storage
 * again and says so in a toast.
 */
export const useStorageMutation = (hostId: string, uuid: string) => {
  const queryClient = useQueryClient()
  const { run, pending, failure, clearFailure } = useAction()
  return {
    pending,
    failure,
    clearFailure,
    /** `fallback` is the text of a failure that brings none. */
    run: <T>(action: () => Promise<ActionResult<T>>, done: (data: T) => string | null, fallback?: string) =>
      run(
        async () => {
          const result = await action()
          // Also after a refusal, which may mean that the storage changed meanwhile.
          await queryClient.invalidateQueries({ queryKey: machineStorageQueryKey(hostId, uuid) })
          const title = done(unwrapActionResult(result))
          if (title) toast({ title, variant: 'success' })
        },
        { fallback }
      )
  }
}

export type StorageMutation = ReturnType<typeof useStorageMutation>
