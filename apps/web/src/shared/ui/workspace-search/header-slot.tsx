'use client'

import { createContext, useContext, type RefCallback } from 'react'

export const WorkspaceHeaderContext = createContext<RefCallback<HTMLDivElement> | null>(null)
export const CollapsedShortcutsTarget = createContext<HTMLDivElement | null>(null)

/** Mount the one shell-owned control group into the current header row. */
export function WorkspaceSearchSlot({ className = 'ms-auto shrink-0' }: { className?: string }) {
  const mount = useContext(WorkspaceHeaderContext)
  return mount ? (
    <div
      ref={mount}
      className={className}
      data-workspace-search-slot=''
    />
  ) : null
}
