'use client'

import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'

const storageKey = 'rebroid.workflow-editor.library'

/** Whether the step library is open or folded to a strip of icons. The choice is remembered. */
export const useWorkflowLibraryOpen = () => useStoredText(storageKey) !== 'closed'

export const setWorkflowLibraryOpen = (open: boolean) => storeChoice(storageKey, open ? 'open' : 'closed')
