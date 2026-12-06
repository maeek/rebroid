'use client'

import { createContext, useRef, type ReactNode, type RefObject } from 'react'

type ResourceIndicatorBounds = { transform: string; width: string; height: string }
export type ResourceSelection = {
  id: string
  scrollLeft?: number
  origin: ResourceIndicatorBounds
  interrupted?: { bounds: ResourceIndicatorBounds; startedAt: number }
}
export const ResourceNavigationMotionContext = createContext<RefObject<Map<string, ResourceSelection>> | null>(null)

/** Keep the selected tab across section remounts within one resource. */
export const ResourceNavigationMotionScope = ({ children }: { children: ReactNode }) => {
  const selections = useRef(new Map<string, ResourceSelection>())
  return (
    <ResourceNavigationMotionContext.Provider value={selections}>{children}</ResourceNavigationMotionContext.Provider>
  )
}
