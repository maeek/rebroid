'use client'

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { isViewerRecordedInputMessage } from '@rebroid/core/android/viewer-input-recording'
import {
  isDisplayFrameSize,
  isViewerClipboardMessage,
  isViewerControlEventMessage,
  isViewerControlResultMessage,
  isViewerKeyboardCaptureMessage,
  isViewerKeyboardEventMessage,
  isViewerMessage,
  isViewerSizeMessage,
  viewerClipboardTextMaxLength,
  viewerMessageType,
  type ViewerControlEventMessage,
  type ViewerDisplayFitMessage,
  type ViewerKeyboardCaptureMessage,
  type ViewerPresentationMessage,
  type ViewerRecordInputMessage
} from '@rebroid/core/android/viewer-messages'
import { useTranslations } from 'next-intl'
import {
  isDisplayViewerStreamMetrics,
  isDisplayViewerStreamStatus
} from '@/features/applications/viewer/display/display-viewer-stream-status'
import {
  addViewerKeyboardRelay,
  listenForViewerWorkspaceSearch,
  viewerControlCommandEventType
} from '@/features/applications/viewer/player/viewer-keyboard-relay'
import { toast } from '@/hooks/use-toast'
import {
  getRecordingDeviceId,
  reportViewerRecordedInput,
  subscribeViewerInputRecording
} from '@/shared/model/viewer-input-recording'
import { copyDeviceSelection, receiveClipboardText, requestClipboard } from './live-clipboard'
import { ViewerRunNotice } from './viewer-run-notice'
import type { ViewerControlCommandEventDetail } from '@/features/applications/viewer/player/viewer-keyboard-relay'
import type { DisplayFrameSize, ViewerStreamMetricsV4, ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

let nextControlRequest = 0

export const DisplayViewerFrame = ({
  src,
  keyboardCaptureEnabled,
  onStreamStatus,
  onStreamMetrics,
  onDisplaySize,
  clipboardSessionId,
  surfaceId,
  isActive = true,
  compact = false,
  onActivate,
  onMinimizeShortcut,
  deviceId,
  fitDisplay
}: {
  src: string
  /** The device shown, so a workflow recording on it can receive its input. */
  deviceId?: string
  keyboardCaptureEnabled: boolean
  onStreamStatus?: (status: ViewerStreamStatus) => void
  onDisplaySize?: (size: DisplayFrameSize) => void
  onStreamMetrics?: (metrics: ViewerStreamMetricsV4) => void
  clipboardSessionId?: string
  surfaceId?: string
  isActive?: boolean
  compact?: boolean
  onActivate?: () => void
  onMinimizeShortcut?: () => void
  /** Resizes the Android display to this frame. Undefined for a display that keeps its own size. */
  fitDisplay?: boolean
}) => {
  const t = useTranslations('viewer.frame')
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const hasSizeEvent = useRef(false)
  const capturesKeyboard = isActive && keyboardCaptureEnabled && !compact
  const minimizeShortcutEnabled = Boolean(isActive && onMinimizeShortcut && !capturesKeyboard && !compact)
  const enabledRef = useRef(capturesKeyboard)
  const viewerOriginRef = useRef<string | null>(null)
  const pendingControls = useRef(new Map<string, (error?: string) => void>())

  const getViewerOrigin = useCallback(() => viewerOriginRef.current ?? window.location.origin, [])
  const recordingDeviceId = useSyncExternalStore(subscribeViewerInputRecording, getRecordingDeviceId, () => null)
  const recordsInput = Boolean(deviceId && recordingDeviceId === deviceId && isActive && !compact)

  // Recorded steps hold coordinates of the device's own size.
  const fitsDisplay = fitDisplay === undefined ? undefined : fitDisplay && recordingDeviceId !== deviceId

  const postDisplayFit = useCallback(() => {
    if (fitsDisplay === undefined) return
    iframeRef.current?.contentWindow?.postMessage(
      { type: viewerMessageType.displayFit, enabled: fitsDisplay } satisfies ViewerDisplayFitMessage,
      getViewerOrigin()
    )
  }, [fitsDisplay, getViewerOrigin])

  const postRecordInput = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: viewerMessageType.recordInput, enabled: recordsInput } satisfies ViewerRecordInputMessage,
      getViewerOrigin()
    )
  }, [getViewerOrigin, recordsInput])

  const postPresentation = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: viewerMessageType.presentation, compact, minimizeShortcutEnabled } satisfies ViewerPresentationMessage,
      getViewerOrigin()
    )
  }, [compact, getViewerOrigin, minimizeShortcutEnabled])

  const postKeyboardCapturePreference = useCallback(
    (enabled: boolean) => {
      const targetWindow = iframeRef.current?.contentWindow
      if (!targetWindow) {
        return
      }

      targetWindow.postMessage(
        {
          type: viewerMessageType.keyboardCapture,
          enabled
        } satisfies ViewerKeyboardCaptureMessage,
        getViewerOrigin()
      )
    },
    [getViewerOrigin]
  )

  const scheduleKeyboardCaptureSync = useCallback(
    (enabled: boolean) => {
      const attempts = [0, 150, 400, 900]
      const timers = attempts.map(delay => window.setTimeout(() => postKeyboardCapturePreference(enabled), delay))

      return () => {
        timers.forEach(timer => window.clearTimeout(timer))
      }
    },
    [postKeyboardCapturePreference]
  )

  useEffect(() => {
    enabledRef.current = capturesKeyboard
    return scheduleKeyboardCaptureSync(enabledRef.current)
  }, [capturesKeyboard, scheduleKeyboardCaptureSync])

  useEffect(() => {
    try {
      viewerOriginRef.current = new URL(src, window.location.href).origin
    } catch {
      viewerOriginRef.current = window.location.origin
    }
    hasSizeEvent.current = false
    const pending = pendingControls.current
    return () => {
      for (const finish of pending.values()) finish(t('displayChanged'))
    }
  }, [src, t])

  useEffect(postPresentation, [postPresentation, src])
  useEffect(postRecordInput, [postRecordInput, src])
  useEffect(postDisplayFit, [postDisplayFit, src])

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      const viewerOrigin = getViewerOrigin()
      if (event.origin !== viewerOrigin) return
      const fromViewer = event.source === iframeRef.current?.contentWindow
      if (fromViewer && isViewerMessage(event.data, viewerMessageType.activateDisplay)) {
        if (!compact) onActivate?.()
        return
      }
      if (fromViewer && isViewerMessage(event.data, viewerMessageType.minimizeShortcut)) {
        if (minimizeShortcutEnabled && !enabledRef.current) onMinimizeShortcut?.()
        return
      }
      if (fromViewer && isViewerRecordedInputMessage(event.data)) {
        if (recordsInput && deviceId) reportViewerRecordedInput(deviceId, event.data.input)
        return
      }
      if (fromViewer && isViewerControlResultMessage(event.data)) {
        const failure = event.data.message || t('commandFailed')
        pendingControls.current.get(event.data.requestId)?.(event.data.ok ? undefined : failure)
        return
      }
      if (fromViewer && isDisplayViewerStreamStatus(event.data)) {
        onStreamStatus?.(event.data)
        return
      }
      if (fromViewer && isViewerSizeMessage(event.data)) {
        hasSizeEvent.current = true
        onDisplaySize?.({ width: event.data.width, height: event.data.height })
        return
      }
      if (fromViewer && isDisplayViewerStreamMetrics(event.data)) {
        // Older sidecars publish dimensions only in their periodic metrics.
        if (!hasSizeEvent.current && isDisplayFrameSize(event.data)) {
          onDisplaySize?.({ width: event.data.width, height: event.data.height })
        }
        onStreamMetrics?.(event.data)
        return
      }
      if (fromViewer && clipboardSessionId && !compact && isViewerClipboardMessage(event.data)) {
        receiveClipboardText(clipboardSessionId, event.data.text)
        return
      }

      if (event.source !== window.parent || !isActive || compact) return
      if (!isViewerKeyboardCaptureMessage(event.data)) {
        if (
          (enabledRef.current && isViewerKeyboardEventMessage(event.data)) ||
          (isViewerControlEventMessage(event.data) && (!event.data.surfaceId || event.data.surfaceId === surfaceId))
        ) {
          iframeRef.current?.contentWindow?.postMessage(event.data, viewerOrigin)
        }
        return
      }

      enabledRef.current = keyboardCaptureEnabled && event.data.enabled
      postKeyboardCapturePreference(enabledRef.current)
    }

    window.addEventListener('message', handleMessage)

    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [
    getViewerOrigin,
    compact,
    isActive,
    keyboardCaptureEnabled,
    minimizeShortcutEnabled,
    onActivate,
    onMinimizeShortcut,
    onStreamMetrics,
    onDisplaySize,
    clipboardSessionId,
    onStreamStatus,
    postKeyboardCapturePreference,
    surfaceId,
    recordsInput,
    deviceId,
    t
  ])

  useEffect(() => {
    const relayControlCommand = (event: Event) => {
      const customEvent = event as CustomEvent<ViewerControlCommandEventDetail>
      const command = customEvent.detail?.command
      const targetSurfaceId = customEvent.detail?.surfaceId
      const targetWindow = iframeRef.current?.contentWindow
      if (!command || !targetWindow || compact || (targetSurfaceId ? targetSurfaceId !== surfaceId : !isActive)) {
        return
      }

      if (customEvent.defaultPrevented) return
      customEvent.preventDefault()
      const onResult = customEvent.detail.onResult
      const requestId = onResult ? String(++nextControlRequest) : undefined
      if (requestId && onResult) {
        const finish = (error?: string) => {
          window.clearTimeout(timer)
          pendingControls.current.delete(requestId)
          onResult(error)
        }
        const timer = window.setTimeout(() => finish(t('commandUnconfirmed')), 9_000)
        pendingControls.current.set(requestId, finish)
      }
      targetWindow.postMessage(
        {
          type: viewerMessageType.controlEvent,
          command,
          requestId
        } satisfies ViewerControlEventMessage,
        getViewerOrigin()
      )
    }

    window.addEventListener(viewerControlCommandEventType, relayControlCommand)

    return () => {
      window.removeEventListener(viewerControlCommandEventType, relayControlCommand)
    }
  }, [compact, getViewerOrigin, isActive, surfaceId, t])

  useEffect(() => {
    if (!capturesKeyboard) return listenForViewerWorkspaceSearch(iframeRef.current)
    const lifetime = new AbortController()
    const signal = () => AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)])
    const prefix = src.startsWith('/external-display/') ? '/external-display' : ''
    const stop = addViewerKeyboardRelay({
      onCopySelection: clipboardSessionId
        ? () => {
            void copyDeviceSelection(clipboardSessionId, signal(), prefix).catch(() => {
              if (!lifetime.signal.aborted)
                toast({
                  title: t('copyFailed'),
                  description: t('copyFailedDescription'),
                  variant: 'danger'
                })
            })
          }
        : undefined,
      frame: iframeRef.current,
      onPasteText: clipboardSessionId
        ? text => {
            if (text.length > viewerClipboardTextMaxLength) {
              toast({
                title: t('pasteTooLong'),
                description: t('pasteTooLongDescription', { max: viewerClipboardTextMaxLength }),
                variant: 'danger'
              })
              return
            }
            void requestClipboard(clipboardSessionId, { action: 'paste', text }, signal(), prefix).catch(() =>
              toast({
                title: t('pasteUnconfirmed'),
                description: t('pasteUnconfirmedDescription'),
                variant: 'danger'
              })
            )
          }
        : undefined,
      getTargetOrigin: getViewerOrigin,
      getTargetWindow: () => iframeRef.current?.contentWindow,
      isEnabled: () => enabledRef.current
    })
    return () => {
      lifetime.abort()
      stop()
    }
  }, [capturesKeyboard, getViewerOrigin, clipboardSessionId, src, t])

  return (
    <>
      <iframe
        ref={iframeRef}
        title={t('iframeTitle')}
        src={src}
        className='block h-full w-full border-0 bg-black'
        data-viewer-compact={compact ? '' : undefined}
        allow='fullscreen; clipboard-write; autoplay'
        onFocus={compact ? undefined : onActivate}
        onContextMenu={event => event.preventDefault()}
        onLoad={() => {
          postPresentation()
          postRecordInput()
          postDisplayFit()
          postKeyboardCapturePreference(enabledRef.current)
        }}
      />
      {deviceId && (
        <ViewerRunNotice
          deviceId={deviceId}
          compact={compact}
        />
      )}
    </>
  )
}
