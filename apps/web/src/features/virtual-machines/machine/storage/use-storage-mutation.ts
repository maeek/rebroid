'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@/hooks/use-toast'
import { ActionResultError, type ActionError, type ActionResult } from '@/shared/actions/action-result'
import { machineStorageQueryKey } from './use-machine-storage'

/**
 * Runs one storage action at a time. A failure is kept for the dialog that started it; a success reads the storage
 * again and says so in a toast.
 */
export const useStorageMutation = (hostId: string, uuid: string) => {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const run = async <T>(action: () => Promise<ActionResult<T>>, done: (data: T) => string | null): Promise<boolean> => {
    setPending(true)
    setFailure(null)
    try {
      const result = await action()
      await queryClient.invalidateQueries({ queryKey: machineStorageQueryKey(hostId, uuid) })
      if (!result.ok) {
        setFailure(result.error)
        return false
      }
      const title = done(result.data)
      if (title) toast({ title, variant: 'success' })
      return true
    } finally {
      setPending(false)
    }
  }
  return {
    pending,
    failure: failure ? new ActionResultError(failure) : null,
    clearFailure: () => setFailure(null),
    run
  }
}

export type StorageMutation = ReturnType<typeof useStorageMutation>
