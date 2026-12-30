'use client'

import { useState } from 'react'
import type { RecipeDraft } from './recipe-draft'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

type Kept = { hostId: string; blank: RecipeDraft; draft: RecipeDraft }

/**
 * The hardware in the form. It starts from what the agent offers as soon as that is read, and starts again on another
 * agent, which has other storage and networks. Null until then.
 */
export const useRecipeDraft = (
  hostId: string | null,
  options: VirtualMachineCreationOptions | undefined,
  begin: (options: VirtualMachineCreationOptions) => RecipeDraft
) => {
  const [kept, setKept] = useState<Kept | null>(null)
  const current = kept?.hostId === hostId ? kept : null
  if (hostId && options && !current) {
    const blank = begin(options)
    setKept({ hostId, blank, draft: blank })
  }
  return {
    draft: current?.draft ?? null,
    /** What the form started with, or was saved with last. */
    blank: current?.blank ?? null,
    setDraft: (draft: RecipeDraft) => setKept(now => now && { ...now, draft }),
    startOver: () => setKept(now => now && { ...now, draft: now.blank }),
    keepSaved: (draft: RecipeDraft) => setKept(now => now && { ...now, blank: draft })
  }
}
