'use client'

import { useSyncExternalStore } from 'react'

type NavigationExpansion = Readonly<Record<string, boolean>>

/**
 * Which navigation groups are open, kept for the page session so a group stays as the person left it
 * when the page changes, the sidebar remounts or the mobile drawer reopens.
 */
let expansion: NavigationExpansion = {}
const listeners = new Set<() => void>()
const noExpansion: NavigationExpansion = {}

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

const getSnapshot = () => expansion
const getServerSnapshot = () => noExpansion

export const setNavigationGroupExpanded = (label: string, open: boolean) => {
  if (expansion[label] === open) return
  expansion = { ...expansion, [label]: open }
  for (const listener of listeners) listener()
}

/** Opens a group the person has not toggled yet, such as the one holding the current page. */
export const openUntouchedNavigationGroup = (label: string) => {
  if (expansion[label] === undefined) setNavigationGroupExpanded(label, true)
}

export const useNavigationExpansion = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

export const resetNavigationExpansionForTests = () => {
  expansion = {}
}
