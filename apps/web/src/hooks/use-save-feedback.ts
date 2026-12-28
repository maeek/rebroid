'use client'

import { useCallback } from 'react'
import { useConfirmedFeedback } from './use-confirmed-feedback'

/** Confirm successful writes with a stable draft key, e.g. a serialized form, so revalidation does not clear feedback. */
export const useSaveFeedback = <Draft>(draft: Draft) => {
  const { confirmation, confirm, reset } = useConfirmedFeedback<{ draft: Draft }>()
  if (confirmation && !Object.is(confirmation.draft, draft)) reset()

  const confirmSaved = useCallback((savedDraft: Draft) => confirm({ draft: savedDraft }), [confirm])

  return { saved: confirmation !== null, confirmSaved, resetSaveFeedback: reset }
}
