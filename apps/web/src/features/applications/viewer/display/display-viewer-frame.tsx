'use client'

import { useCallback, useEffect, useRef } from 'react'
import {
  isDisplayFrameSize,
  isDisplayViewerStreamMetrics,
  isDisplayViewerStreamStatus
} from '@/features/applications/viewer/display/display-viewer-stream-status'
import {
  addViewerKeyboardRelay,
  listenForViewerWorkspaceSearch,
  keyboardCaptureMessageType,
  keyboardEventMessageType,
  viewerControlCommandEventType,
  viewerControlMessageType,
  viewerControlResultMessageType
} from '@/features/applications/viewer/player/viewer-keyboard-relay'
import { toast } from '@/hooks/use-toast'
import { copyDeviceSelection, receiveClipboardText, requestClipboard } from './live-clipboard'
import type { ViewerControlCommandEventDetail } from '@/features/applications/viewer/player/viewer-keyboard-relay'
import type {
  DisplayFrameSize,
  ViewerStreamMetricsV4,
  ViewerStreamStatus
} from '@rebroid/android-application-core/viewer-stream'

const presentationMessageType = 'rebroid-viewer-presentation'
const minimizeShortcutMessageType = 'rebroid-viewer-minimize-shortcut'
const activateDisplayMessageType = 'rebroid-viewer-activate-display'

const isKeyboardCaptureMessage = (value: unknown): value is { type: string; enabled: boolean } => {
  if (!value || typeof value !== 'object') {
    return false
  }

  const record = value as Record<string, unknown>
  return record.type === keyboardCaptureMessageType && typeof record.enabled === 'boolean'
}

const isKeyboardEventMessage = (value: unknown): value is { type: string; eventType: string } => {
  if (!value || typeof value !== 'object') {
    return false
  }

  const record = value as Record<string, unknown>
  return (
    record.type === keyboardEventMessageType &&
    (record.eventType === 'keydown' || record.eventType === 'keyup') &&
    typeof record.code === 'string'
  )
}

const isViewerControlMessage = (value: unknown): value is { type: string; command: string; surfaceId?: string } => {
  if (!value || typeof value !== 'object') {
    return false
  }

  const record = value as Record<string, unknown>
  return (
    record.type === viewerControlMessageType &&
    typeof record.command === 'string' &&
    (record.surfaceId === undefined || typeof record.surfaceId === 'string')
  )
}

const isViewerControlResult = (value: unknown): value is { requestId: string; ok: boolean; message?: string } => {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    record.type === viewerControlResultMessageType &&
    typeof record.requestId === 'string' &&
    typeof record.ok === 'boolean' &&
    (record.message === undefined || typeof record.message === 'string')
  )
}

const hasMessageType = (value: unknown, type: string) =>
  Boolean(value && typeof value === 'object' && 'type' in value && value.type === type)

let nextControlRequest = 0

export const DisplayViewerFrame = ({
  src,
  keyboardCaptureEnabled,
  onStreamStatus,
  onStreamMetrics,
  onDisplaySize,
  onClipboard,
  clipboardSessionId,
  surfaceId,
  isActive = true,
  compact = false,
  onActivate,
  onMinimizeShortcut
}: {
  src: string
  keyboardCaptureEnabled: boolean
  onStreamStatus?: (status: ViewerStreamStatus) => void
  onDisplaySize?: (size: DisplayFrameSize) => void
  onStreamMetrics?: (metrics: ViewerStreamMetricsV4) => void
  onClipboard?: (text: string) => void
  clipboardSessionId?: string
  surfaceId?: string
  isActive?: boolean
  compact?: boolean
  onActivate?: () => void
  onMinimizeShortcut?: () => void
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const hasSizeEvent = useRef(false)
  const capturesKeyboard = isActive && keyboardCaptureEnabled && !compact
  const minimizeShortcutEnabled = Boolean(isActive && onMinimizeShortcut && !capturesKeyboard && !compact)
  const enabledRef = useRef(capturesKeyboard)
  const viewerOriginRef = useRef<string | null>(null)
  const pendingControls = useRef(new Map<string, (error?: string) => void>())

  const getViewerOrigin = useCallback(() => viewerOriginRef.current ?? window.location.origin, [])

  const postPresentation = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: presentationMessageType, compact, minimizeShortcutEnabled },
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
          type: keyboardCaptureMessageType,
          enabled
        },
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
      for (const finish of pending.values()) finish('The viewer display changed.')
    }
  }, [src])

  useEffect(postPresentation, [postPresentation, src])

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      const viewerOrigin = getViewerOrigin()
      if (event.origin !== viewerOrigin) return
      const fromViewer = event.source === iframeRef.current?.contentWindow
      if (fromViewer && hasMessageType(event.data, activateDisplayMessageType)) {
        if (!compact) onActivate?.()
        return
      }
      if (fromViewer && hasMessageType(event.data, minimizeShortcutMessageType)) {
        if (minimizeShortcutEnabled && !enabledRef.current) onMinimizeShortcut?.()
        return
      }
      if (fromViewer && isViewerControlResult(event.data)) {
        const failure = event.data.message || 'The viewer did not execute the command.'
        pendingControls.current.get(event.data.requestId)?.(event.data.ok ? undefined : failure)
        return
      }
      if (fromViewer && isDisplayViewerStreamStatus(event.data)) {
        onStreamStatus?.(event.data)
        return
      }
      if (fromViewer && hasMessageType(event.data, 'rebroid-viewer-size') && isDisplayFrameSize(event.data)) {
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
      if (
        fromViewer &&
        (clipboardSessionId || (isActive && onClipboard)) &&
        !compact &&
        event.data &&
        typeof event.data === 'object' &&
        'type' in event.data &&
        event.data.type === 'rebroid-viewer-clipboard' &&
        'text' in event.data &&
        typeof event.data.text === 'string' &&
        event.data.text.length <= 64 * 1024
      ) {
        if (clipboardSessionId) receiveClipboardText(clipboardSessionId, event.data.text)
        if (isActive) onClipboard?.(event.data.text)
        return
      }

      if (event.source !== window.parent || !isActive || compact) return
      if (!isKeyboardCaptureMessage(event.data)) {
        if (
          (enabledRef.current && isKeyboardEventMessage(event.data)) ||
          (isViewerControlMessage(event.data) && (!event.data.surfaceId || event.data.surfaceId === surfaceId))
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
    onClipboard,
    clipboardSessionId,
    onStreamStatus,
    postKeyboardCapturePreference,
    surfaceId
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
        const timer = window.setTimeout(() => finish('The viewer did not confirm the command.'), 9_000)
        pendingControls.current.set(requestId, finish)
      }
      targetWindow.postMessage(
        {
          type: viewerControlMessageType,
          command,
          requestId
        },
        getViewerOrigin()
      )
    }

    window.addEventListener(viewerControlCommandEventType, relayControlCommand)

    return () => {
      window.removeEventListener(viewerControlCommandEventType, relayControlCommand)
    }
  }, [compact, getViewerOrigin, isActive, surfaceId])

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
                  title: 'Could not copy to this browser',
                  description: 'Choose Read Android clipboard, then Copy to this device.',
                  variant: 'danger'
                })
            })
          }
        : undefined,
      frame: iframeRef.current,
      onPasteText: clipboardSessionId
        ? text => {
            if (text.length > 64 * 1024) {
              toast({
                title: 'Paste is too long',
                description: 'Paste up to 65,536 characters at once.',
                variant: 'danger'
              })
              return
            }
            void requestClipboard(clipboardSessionId, { action: 'paste', text }, signal(), prefix).catch(() =>
              toast({
                title: 'Could not confirm paste',
                description: 'Check the device before retrying.',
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
  }, [capturesKeyboard, getViewerOrigin, clipboardSessionId, src])

  return (
    <iframe
      ref={iframeRef}
      title='display viewer'
      src={src}
      className='block h-full w-full border-0 bg-black'
      data-viewer-compact={compact ? '' : undefined}
      allow='fullscreen; clipboard-write; autoplay'
      onFocus={compact ? undefined : onActivate}
      onContextMenu={event => event.preventDefault()}
      onLoad={() => {
        postPresentation()
        postKeyboardCapturePreference(enabledRef.current)
      }}
    />
  )
}
