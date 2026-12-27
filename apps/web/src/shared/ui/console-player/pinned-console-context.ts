'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { ConsoleClosure } from './console-session'
import type { ViewerTopBarPlaces } from '@/shared/ui/device-page/viewer-top-bar'
import type { Route } from 'next'

/**
 * A console docked in its page that can be pinned to the mini-player. The owning feature supplies how the console
 * renders; the mini-player provider only holds it, so the provider imports no console feature.
 */
export type DockedConsole = {
  /** The id the console has in recent apps and links, for example `vm:<hostId>/<uuid>`. */
  id: string
  name: string
  viewerHref: Route
  canExpand: boolean
  /** Where the console shows while it is on its page. */
  element: HTMLDivElement
  /** The page's top bar, which its context does not reach from here. */
  topBar: ViewerTopBarPlaces | null
  closedLabel: (closure: ConsoleClosure) => string
  render: (state: {
    floating: boolean
    onPin?: () => void
    onClosure: (closure: ConsoleClosure | null) => void
  }) => ReactNode
}

export const PinnedConsoleContext = createContext<{
  pinnedId: string | undefined
  registerConsole: (registration: symbol, console: DockedConsole) => void
  unregisterConsole: (registration: symbol) => void
  restore: (id: string) => void
} | null>(null)

export const usePinnedConsole = () => useContext(PinnedConsoleContext)
