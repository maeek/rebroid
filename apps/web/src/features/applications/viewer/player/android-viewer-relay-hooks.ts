import { useEffect } from 'react'
import type { RefObject } from 'react'
import {
  viewerMessageType,
  type ViewerControlEventMessage,
  type ViewerKeyboardCaptureMessage
} from '@rebroid/core/android/viewer-messages'
import {
  addViewerKeyboardRelay,
  listenForViewerWorkspaceSearch,
  viewerControlCommandEventType
} from '@/features/applications/viewer/player/viewer-keyboard-relay'
import type { ViewerControlCommandEventDetail } from '@/features/applications/viewer/player/viewer-keyboard-relay'

export const postKeyboardCaptureState = (targetWindow: Window | null | undefined, enabled: boolean) => {
  targetWindow?.postMessage(
    {
      type: viewerMessageType.keyboardCapture,
      enabled
    } satisfies ViewerKeyboardCaptureMessage,
    window.location.origin
  )
}

export const useViewerControlRelay = (
  viewerSrc: string | null,
  viewerFrameRef: RefObject<HTMLIFrameElement | null>
) => {
  useEffect(() => {
    if (!viewerSrc || typeof window === 'undefined') {
      return
    }

    const relayControlCommand = (event: Event) => {
      const customEvent = event as CustomEvent<ViewerControlCommandEventDetail>
      const command = customEvent.detail?.command
      const targetSurfaceId = customEvent.detail?.surfaceId
      const targetWindow = viewerFrameRef.current?.contentWindow
      if (!command || targetSurfaceId || !targetWindow) {
        return
      }

      customEvent.preventDefault()
      targetWindow.postMessage(
        {
          type: viewerMessageType.controlEvent,
          command,
          surfaceId: 'main'
        } satisfies ViewerControlEventMessage,
        window.location.origin
      )
    }

    window.addEventListener(viewerControlCommandEventType, relayControlCommand)

    return () => {
      window.removeEventListener(viewerControlCommandEventType, relayControlCommand)
    }
  }, [viewerFrameRef, viewerSrc])
}

export const useKeyboardCaptureSync = (
  viewerSrc: string | null,
  viewerFrameRef: RefObject<HTMLIFrameElement | null>,
  enabled: boolean
) => {
  useEffect(() => {
    if (!viewerSrc || typeof window === 'undefined') {
      return
    }

    const attempts = [0, 150, 400, 900]
    const timers = attempts.map(delay =>
      window.setTimeout(() => {
        postKeyboardCaptureState(viewerFrameRef.current?.contentWindow, enabled)
      }, delay)
    )

    return () => {
      timers.forEach(timer => window.clearTimeout(timer))
    }
  }, [enabled, viewerFrameRef, viewerSrc])
}

export const useKeyboardRelay = (
  viewerSrc: string | null,
  viewerFrameRef: RefObject<HTMLIFrameElement | null>,
  enabled: boolean
) => {
  useEffect(() => {
    if (!viewerSrc || typeof window === 'undefined') {
      return
    }

    const stopSearch = listenForViewerWorkspaceSearch(viewerFrameRef.current)
    if (!enabled) return stopSearch
    const stop = addViewerKeyboardRelay({
      getTargetOrigin: () => window.location.origin,
      getTargetWindow: () => viewerFrameRef.current?.contentWindow,
      isEnabled: () => true
    })
    return () => {
      stop()
      stopSearch()
    }
  }, [enabled, viewerFrameRef, viewerSrc])
}
