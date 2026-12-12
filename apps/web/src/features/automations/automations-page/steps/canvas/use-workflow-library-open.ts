'use client'

import { useSyncExternalStore } from 'react'

const storageKey = 'rebroid.workflow-editor.library'
const listeners = new Set<() => void>()
let fallback = true

const read = () => {
  try {
    const stored = window.localStorage.getItem(storageKey)
    return stored === null ? fallback : stored === 'open'
  } catch {
    return fallback
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the step library is open or folded to a strip of icons. The choice is remembered. */
export const useWorkflowLibraryOpen = () => useSyncExternalStore(subscribe, read, () => true)

export const setWorkflowLibraryOpen = (open: boolean) => {
  fallback = open
  try {
    window.localStorage.setItem(storageKey, open ? 'open' : 'closed')
  } catch {
    // Private browsing can refuse storage; the choice still holds for this visit.
  }
  for (const listener of listeners) listener()
}
