'use client'

import { createContext, useContext } from 'react'
import type { DisplaySize, DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'
import type { ScrcpySession } from '@/shared/contracts/application'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { ViewerStreamMetricsV4, ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

export type DockedViewer = {
  appId: string
  name: string
  runtime: string
  session: { value: ScrcpySession; requestAt: number }
  element: HTMLDivElement
  surface: DisplayViewerSurface
  frameGeneration: number
  displaySize: DisplaySize
  canControl: boolean
  canClipboard: boolean
  isActive: boolean
  keyboardCaptureEnabled: boolean
  onDisplaySize: (size: DisplaySize) => void
  onStreamMetrics: (metrics: ViewerStreamMetricsV4) => void
  onStreamStatus: (status: ViewerStreamStatus) => void
  onRetry: () => void
  onFocus?: () => void
  retrying: boolean
  retryError: string | null
}

/** A virtual machine's console, docked in its page and pinned to the mini-player from there. */
export type DockedVmConsole = {
  /** The same id the machine has in recent apps and links: `vm:<hostId>/<uuid>`. */
  id: string
  hostId: string
  uuid: string
  name: string
  initial: VirtualMachineDetailRead
  abilities: VirtualMachineAbilities
  hostHref?: string
  fullPageHref?: string
  /** Where the console shows while it is on its page. */
  element: HTMLDivElement
}

export const PinnedViewerContext = createContext<{
  isDesktop: boolean
  pinnedAppId: string | undefined
  getSession: (
    appId: string,
    runtime: string
  ) => { value: ScrcpySession; requestAt: number; runtime: string } | undefined
  register: (registration: symbol, viewer: DockedViewer) => void
  unregister: (registration: symbol) => void
  registerVm: (registration: symbol, vm: DockedVmConsole) => void
  unregisterVm: (registration: symbol) => void
  minimize: (appId: string) => void
  restore: (appId: string) => void
  requestFullscreen: (appId: string) => boolean
  isFullscreenHost: (appId: string, element: Element) => boolean
} | null>(null)

export const usePinnedViewer = () => useContext(PinnedViewerContext)
