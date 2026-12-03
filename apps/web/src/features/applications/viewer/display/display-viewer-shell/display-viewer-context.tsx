'use client'

import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { openViewerPopout } from '@/features/applications/viewer/display/display-viewer-shell/actions/viewer-popout'
import { useDisplayViewerShellState } from '@/features/applications/viewer/display/display-viewer-shell/hooks/use-display-viewer-shell-state'
import {
  fitAspectRatio,
  fallbackDisplayViewportHeight
} from '@/features/applications/viewer/display/display-viewer-shell/surface/surface-layout'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'
import type { DockedViewer } from '@/features/applications/viewer/mini-player/pinned-viewer-context'
import type {
  ViewerStreamMetricsV4,
  ViewerFrameObservation,
  ViewerStreamStatus
} from '@rebroid/android-application-core/viewer-stream'

type DisplayViewerShellState = ReturnType<typeof useDisplayViewerShellState>

type DisplayViewerContextValue = {
  applicationId: string
  canCaptureScreenshot: boolean
  canClipboard?: boolean
  dockedSession?: Pick<DockedViewer, 'name' | 'runtime' | 'session'>
  canControl: boolean
  controlsEnabled: boolean
  compact: boolean
} & DisplayViewerShellState

export type DisplayViewerProviderValue = {
  applicationId: string
  canCaptureScreenshot: boolean
  canClipboard?: boolean
  dockedSession?: Pick<DockedViewer, 'name' | 'runtime' | 'session'>
  canControl: boolean
  controlsEnabled: boolean
  initialKeyboardCaptureEnabled: boolean
  onKeyboardCaptureChange?: (enabled: boolean) => void
  onStreamMetrics?: (surfaceId: string, metrics: ViewerStreamMetricsV4) => void
  onStreamIssue?: (surfaceId: string, status: ViewerStreamStatus) => void
  onFirstFrame?: (observation?: ViewerFrameObservation) => void
  onSurfacesChanged?: () => void
  surfaces: DisplayViewerSurface[]
  surfaceRefreshVersion?: number
}

const DisplayViewerContext = createContext<DisplayViewerContextValue | null>(null)

export const DisplayViewerProvider = ({
  children,
  value
}: {
  children: ReactNode
  value: DisplayViewerProviderValue
}) => {
  const compact = useDesktopViewport() === false
  const shell = useDisplayViewerShellState({
    applicationId: value.applicationId,
    surfaces: value.surfaces,
    controlsEnabled: value.controlsEnabled,
    compact,
    surfaceRefreshVersion: value.surfaceRefreshVersion,
    initialKeyboardCaptureEnabled: value.initialKeyboardCaptureEnabled,
    onSurfacesChanged: value.onSurfacesChanged,
    onKeyboardCaptureChange: value.onKeyboardCaptureChange,
    onStreamMetrics: value.onStreamMetrics,
    onStreamIssue: value.onStreamIssue,
    onFirstFrame: value.onFirstFrame
  })

  return (
    <DisplayViewerContext.Provider
      value={{
        applicationId: value.applicationId,
        canCaptureScreenshot: value.canCaptureScreenshot,
        canClipboard: value.canClipboard,
        dockedSession: value.dockedSession,
        canControl: value.canControl,
        controlsEnabled: value.controlsEnabled,
        compact,
        ...shell
      }}
    >
      {children}
    </DisplayViewerContext.Provider>
  )
}

export const useDisplayViewerContext = () => {
  const context = useContext(DisplayViewerContext)

  if (!context) {
    throw new Error('useDisplayViewerContext must be used within DisplayViewerProvider')
  }

  return context
}

export const useStreamingDiagnosticSurfaces = () => useContext(DisplayViewerContext)?.orderedSurfaces

export const useDisplayViewerSurface = (surface: DisplayViewerSurface) => {
  const {
    activeSurface,
    applicationId,
    canCaptureScreenshot,
    canClipboard,
    dockedSession,
    canControl,
    controlsEnabled,
    compact,
    compactSwitcher,
    multipleDisplays,
    fullscreen,
    fullscreenElement,
    fullscreenSurfaceId,
    keyboardCaptureEnabled,
    setActiveSurfaceId,
    setSurfaceSize,
    onStreamMetrics,
    setSurfaceStreamStatus,
    surfaceElementsRef,
    streamStatuses,
    surfaceViewportElementsRef,
    toggleFullscreen,
    toggleKeyboardCapture,
    viewerActions,
    viewerRetry,
    windowSize,
    workspaceSize,
    viewportSizes,
    streamSizes
  } = useDisplayViewerContext()
  const fullscreenSurface = fullscreenSurfaceId === surface.id
  const displaySize = streamSizes[surface.id] ?? surface.displaySize
  const ratio = displaySize.width / displaySize.height
  const viewportSize = viewportSizes[surface.id]
  const mediaSize = fullscreenSurface
    ? fitAspectRatio(ratio, windowSize.width || viewportSize.width, windowSize.height || fallbackDisplayViewportHeight)
    : null

  const toggleSurfaceFullscreen = () => {
    setActiveSurfaceId(surface.id)
    void toggleFullscreen(surfaceViewportElementsRef.current[surface.id])
  }

  return {
    applicationId,
    canCaptureScreenshot,
    canClipboard,
    dockedSession,
    canControl,
    controlsEnabled,
    compact,
    compactSwitcher,
    multipleDisplays,
    fullscreen,
    fullscreenElement,
    fullscreenSurface,
    isActive: surface.id === activeSurface?.id,
    isCapturing: viewerActions.isCapturing,
    isClosing: viewerActions.closingSurfaceId === surface.id,
    keyboardCaptureEnabled,
    mediaSize,
    displaySize,
    streamStatus: streamStatuses[surface.id],
    frameGeneration: viewerRetry.frameGenerations[surface.id] ?? 0,
    isRetrying: viewerRetry.retryingSurfaceId === surface.id,
    retryError: viewerRetry.retryError?.surfaceId === surface.id ? viewerRetry.retryError.message : null,
    onRetry: () => viewerRetry.retrySurface(surface.id),
    viewportSize,
    displayHeaderSpace: multipleDisplays ? workspaceSize.headerSpace : 0,
    workspaceHeight: workspaceSize.height,
    onCaptureScreenshot: viewerActions.captureScreenshot,
    onClose: () => viewerActions.closeDisplay(surface),
    onOpenPopout: () => openViewerPopout(applicationId, surface),
    onSelect: () => setActiveSurfaceId(surface.id),
    onDisplaySize: (size: typeof displaySize) => setSurfaceSize(surface.id, size),
    onStreamMetrics: (metrics: ViewerStreamMetricsV4) => onStreamMetrics?.(surface.id, metrics),
    onStreamStatus: (status: ViewerStreamStatus) => setSurfaceStreamStatus(surface.id, status),
    onSurfaceElement: (element: HTMLElement | null) => {
      surfaceElementsRef.current[surface.id] = element
    },
    onToggleFullscreen: toggleSurfaceFullscreen,
    onToggleKeyboardCapture: toggleKeyboardCapture,
    onViewportElement: (element: HTMLDivElement | null) => {
      surfaceViewportElementsRef.current[surface.id] = element
    }
  }
}

export const useDisplayViewerControls = () => {
  const {
    activeSurface,
    applicationId,
    canCaptureScreenshot,
    canControl,
    controlsEnabled,
    fullscreen,
    keyboardCaptureEnabled,
    orderedSurfaces,
    setActiveSurfaceId,
    streamStatuses,
    surfaceViewportElementsRef,
    toggleFullscreen,
    toggleKeyboardCapture,
    viewerActions,
    viewerRetry
  } = useDisplayViewerContext()
  const surface = activeSurface ?? orderedSurfaces[0]

  const toggleSurfaceFullscreen = () => {
    if (!surface) {
      return
    }

    setActiveSurfaceId(surface.id)
    void toggleFullscreen(surfaceViewportElementsRef.current[surface.id])
  }

  return {
    appId: applicationId,
    canCaptureScreenshot,
    canControl,
    fullscreen,
    isCapturing: viewerActions.isCapturing,
    keyboardCaptureEnabled,
    runtimeAvailable: controlsEnabled,
    surfaceId: surface?.id,
    frameKey: surface ? `${surface.src}:${viewerRetry.frameGenerations[surface.id] ?? 0}` : undefined,
    streamBlocked: Boolean(surface && streamStatuses[surface.id]?.blocking),
    onCaptureScreenshot: viewerActions.captureScreenshot,
    onOpenPopout: surface ? () => openViewerPopout(applicationId, surface) : undefined,
    onToggleFullscreen: toggleSurfaceFullscreen,
    onToggleKeyboardCapture: toggleKeyboardCapture
  }
}
