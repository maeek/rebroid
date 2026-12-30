import { useSyncExternalStore } from 'react'

/** The panel beside the page: closed, or open at the list or at one entry. The console keeps it open from page to page. */
type PanelState = { open: boolean; entryId: string | null }

const closed: PanelState = { open: false, entryId: null }
let state = closed
const listeners = new Set<() => void>()

const commit = (next: PanelState) => {
  state = next
  for (const listener of listeners) listener()
}

export const openCenterPanel = (entryId: string | null) => commit({ open: true, entryId })
export const closeCenterPanel = () => commit(closed)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useCenterPanel = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => closed
  )
