'use client'

import { useCallback } from 'react'
import { useAction } from './use-action'
import { useConfirmedFeedback } from './use-confirmed-feedback'

const throwOn = (error: unknown) => {
  throw error
}

/** Saves a setting as soon as it changes, one at a time, and confirms the one that was saved. A failure is thrown. */
export const useImmediateSave = () => {
  const { run, pendingKey = null } = useAction<string>()
  const { confirmation: savedId, confirm, reset } = useConfirmedFeedback<string>()
  const save = useCallback(
    async (id: string, commit: () => Promise<void>) => {
      await run(
        async () => {
          reset()
          await commit()
          confirm(id)
        },
        { key: id, failed: throwOn }
      )
    },
    [confirm, reset, run]
  )
  return { pendingId: pendingKey, savedId, save }
}
