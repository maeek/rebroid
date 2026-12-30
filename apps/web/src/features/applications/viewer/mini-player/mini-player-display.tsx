'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DisplayViewerFrame } from '@/features/applications/viewer/display/display-viewer-frame'
import { StreamStatusIndicator } from '@/features/applications/viewer/display/display-viewer-shell/surface/surface-chrome'
import { ViewerClipboard } from '@/features/applications/viewer/display/display-viewer-shell/surface/viewer-clipboard'
import { ViewerStreamOverlay } from '@/features/applications/viewer/display/display-viewer-shell/surface/viewer-stream-overlay'
import { ViewerActivityKeepalive } from '@/features/applications/viewer/display/viewer-activity-keepalive'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { DesktopMiniPlayer } from './desktop-mini-player'
import { MiniPlayerToolbar } from './mini-player-toolbar'
import { useDockedViewerPosition } from './use-docked-viewer-position'
import type { DockedViewer } from './pinned-viewer-context'
import type { DisplayFrameSize, ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

export const MiniPlayerDisplay = ({
  viewer,
  attached,
  floating,
  expanded,
  onExpandedChange,
  onRestore,
  onClose,
  onMinimize,
  hostElements
}: {
  viewer: DockedViewer
  attached: boolean
  floating: boolean
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  onRestore: () => void
  onClose: () => void
  onMinimize?: () => void
  hostElements: Map<string, HTMLDivElement>
}) => {
  const t = useTranslations('viewer.miniPlayer')
  const tSurface = useTranslations('viewer.surface')
  const controlRoute = useId()
  const frameKey = `${viewer.surface.sessionId}:${viewer.frameGeneration}:${viewer.surface.src}`
  const [stream, setStream] = useState<{
    key: string
    size?: { width: number; height: number }
    status?: ViewerStreamStatus
  }>()
  const status = stream?.key === frameKey ? stream.status : undefined
  const size = (stream?.key === frameKey ? stream.size : undefined) ?? viewer.displaySize
  const compact = floating && !expanded
  const blocked = Boolean(status?.blocking)
  const controlSurface = floating ? controlRoute : viewer.surface.id
  const [fullscreen, setFullscreen] = useState(false)
  const position = useDockedViewerPosition(viewer.element, floating, fullscreen)
  const inlineStyle = fullscreen ? { zIndex: 10 } : position
  const hidden = !floating && !fullscreen && position.display === 'none'

  const setHostElement = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) hostElements.set(viewer.appId, element)
      else hostElements.delete(viewer.appId)
    },
    [hostElements, viewer.appId]
  )

  useEffect(() => {
    const updateFullscreen = () => setFullscreen(document.fullscreenElement === hostElements.get(viewer.appId))
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [hostElements, viewer.appId])

  const onStatus = (next: ViewerStreamStatus) => {
    if (next.sessionId && next.sessionId !== viewer.surface.sessionId) return
    setStream(current => ({ ...(current?.key === frameKey ? current : undefined), key: frameKey, status: next }))
    if (viewer.element.isConnected) viewer.onStreamStatus(next)
  }

  const onDisplaySize = (next: DisplayFrameSize) => {
    setStream(current => {
      if (current?.key === frameKey && current.size?.width === next.width && current.size.height === next.height)
        return current
      return { ...(current?.key === frameKey ? current : undefined), key: frameKey, size: next }
    })
    if (viewer.element.isConnected) viewer.onDisplaySize(next)
  }

  const canMinimize =
    !floating && !fullscreen && viewer.isActive && !(viewer.canControl && viewer.keyboardCaptureEnabled)
  useEffect(() => {
    if (!canMinimize || !onMinimize) return
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.key.toLowerCase() !== 'i' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest('input, textarea, select, [role=textbox], [role=dialog], [role=menu]'))) ||
        document.querySelector('[role=dialog][aria-modal=true]') ||
        !viewer.element.isConnected
      )
        return
      event.preventDefault()
      onMinimize()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [canMinimize, onMinimize, viewer.element])

  return (
    <DesktopMiniPlayer
      name={viewer.name}
      expanded={expanded}
      canExpand={viewer.canControl}
      aspectRatio={size.width / size.height}
      viewerHref={appResourceHref(viewer.appId)}
      restoreLabel={t('restoreViewer')}
      onRestoreInline={attached ? onRestore : undefined}
      onOpenViewer={onRestore}
      onClose={onClose}
      onExpandedChange={onExpandedChange}
      onElement={setHostElement}
      inlineStyle={floating ? undefined : inlineStyle}
      expandedActions={
        viewer.canClipboard && (
          <ViewerClipboard
            key={viewer.surface.sessionId}
            sessionId={viewer.surface.sessionId}
          />
        )
      }
      expandedToolbar={
        <MiniPlayerToolbar
          appId={viewer.appId}
          surfaceId={controlRoute}
          frameKey={frameKey}
          disabled={!viewer.canControl || status?.code !== 'session-ready'}
        />
      }
    >
      {floating && (!blocked || status?.code === 'reconnecting') && (
        <ViewerActivityKeepalive
          applicationId={viewer.appId}
          runtimeKey={viewer.session.value.activityRuntimeKey}
        />
      )}
      <div
        className='h-full w-full'
        inert={blocked || hidden}
        onFocus={floating || hidden ? undefined : viewer.onFocus}
      >
        <DisplayViewerFrame
          deviceId={viewer.appId}
          key={frameKey}
          src={viewer.surface.src}
          compact={compact}
          fitDisplay={viewer.fitDisplay && !floating}
          isActive={!floating && viewer.isActive && !blocked}
          onActivate={!floating && !blocked && !hidden ? viewer.onFocus : undefined}
          surfaceId={blocked ? undefined : controlSurface}
          keyboardCaptureEnabled={!floating && viewer.canControl && viewer.keyboardCaptureEnabled}
          onMinimizeShortcut={canMinimize ? onMinimize : undefined}
          onStreamStatus={onStatus}
          clipboardSessionId={
            viewer.canClipboard && !blocked && !hidden && (floating ? expanded : viewer.isActive)
              ? viewer.surface.sessionId
              : undefined
          }
          onDisplaySize={onDisplaySize}
          onStreamMetrics={metrics => viewer.element.isConnected && viewer.onStreamMetrics(metrics)}
        />
      </div>
      <ViewerStreamOverlay
        status={status}
        retryError={viewer.retryError}
        retryAction={
          viewer.element.isConnected
            ? {
                label: tSurface('retryDisplay'),
                onClick: viewer.onRetry,
                pending: viewer.retrying,
                pendingLabel: tSurface('reopening')
              }
            : { label: t('openViewer'), href: appResourceHref(viewer.appId) }
        }
      />
      {floating && !blocked && status?.code === 'reconnecting' ? (
        <div className='absolute bottom-2 left-2'>
          <StreamStatusIndicator status={status} />
        </div>
      ) : null}
    </DesktopMiniPlayer>
  )
}
