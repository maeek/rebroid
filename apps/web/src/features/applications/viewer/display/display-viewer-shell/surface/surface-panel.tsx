'use client'

import { useContext } from 'react'
import type { ReactNode } from 'react'
import { IconDeviceDesktop, IconDeviceMobile, IconPictureInPicture, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { DisplayViewerFrame } from '@/features/applications/viewer/display/display-viewer-frame'
import { useDisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import { usePinnedViewerRegistration } from '@/features/applications/viewer/display/display-viewer-shell/hooks/use-pinned-viewer-registration'
import { IconActionButton } from '@/features/applications/viewer/display/display-viewer-shell/surface/icon-action-button'
import { SurfaceChrome } from '@/features/applications/viewer/display/display-viewer-shell/surface/surface-chrome'
import { ViewerPointOverlay } from '@/features/applications/viewer/display/display-viewer-shell/surface/viewer-point-overlay'
import { ViewerStreamOverlay } from '@/features/applications/viewer/display/display-viewer-shell/surface/viewer-stream-overlay'
import { ViewerControlBar } from '@/features/applications/viewer/display/viewer-control-bar/viewer-control-bar'
import { cn } from '@/lib/utils'
import { DisplayViewerVisibility } from '@/shared/ui/device-page/display-viewer-visibility'
import { StateView } from '@/shared/ui/state-view'
import { ViewerClipboard } from './viewer-clipboard'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'

export const SurfacePanel = ({
  surface,
  showName,
  chromeActions,
  onDockMiniPlayer
}: {
  surface: DisplayViewerSurface
  showName: boolean
  chromeActions?: ReactNode
  onDockMiniPlayer?: () => void
}) => {
  const t = useTranslations('viewer.surface')
  const viewer = useDisplayViewerSurface(surface)
  const {
    applicationId,
    canControl,
    controlsEnabled,
    compact,
    compactSwitcher,
    multipleDisplays,
    displayHeaderSpace,
    fit,
    fullscreenElement,
    fullscreenSurface,
    isActive,
    isClosing,
    isRetrying,
    frameGeneration,
    retryError,
    keyboardCaptureEnabled,
    onClose,
    onOpenPopout,
    onRetry,
    onSelect,
    onDisplaySize,
    onStreamMetrics,
    onStreamStatus,
    onSurfaceElement,
    onToggleFullscreen,
    streamStatus,
    viewportSize,
    workspaceHeight
  } = viewer
  const viewerVisible = useContext(DisplayViewerVisibility)
  const active = viewerVisible && isActive
  const hidden = compact && !isActive
  const { managed, pinnedViewer, attachViewport } = usePinnedViewerRegistration(surface, viewer, viewerVisible)
  const isFloating = pinnedViewer?.pinnedAppId === applicationId && managed
  // Native fullscreen shows only the host and its DOM descendants, including when the main frame is docked.
  const fullscreenHost =
    fullscreenElement &&
    (fullscreenSurface || (managed && pinnedViewer?.isFullscreenHost(applicationId, fullscreenElement)))
      ? fullscreenElement
      : null
  const miniPlayer = !fullscreenSurface && onDockMiniPlayer
  const aspectRatio = viewportSize.width / Math.max(viewportSize.height, 1)
  const DisplayIcon = surface.kind === 'main' ? IconDeviceMobile : IconDeviceDesktop

  return (
    <section
      ref={onSurfaceElement}
      onPointerDown={compact ? undefined : onSelect}
      aria-label={surface.name}
      inert={hidden}
      className={cn(
        'flex shrink-0 snap-center items-start gap-2',
        compactSwitcher && 'pt-(--viewer-display-header-space)',
        hidden && 'hidden'
      )}
    >
      <div
        className='flex min-w-0 flex-col gap-(--viewer-chrome-gap)'
        style={{ width: viewportSize.width }}
      >
        {multipleDisplays && !compactSwitcher && !compact ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-pressed={isActive}
            onClick={onSelect}
            className={cn(
              'mb-0.5 w-full min-w-0 justify-start px-1.5 text-xs',
              isActive ? 'text-foreground' : 'text-foreground-muted'
            )}
          >
            <DisplayIcon aria-hidden />
            <span className='truncate'>{surface.name}</span>
            <span
              aria-hidden='true'
              className={cn(
                'shrink-0 rounded-control bg-primary/10 px-1.5 py-0.5 text-primary',
                !isActive && 'invisible'
              )}
            >
              {t('active')}
            </span>
          </Button>
        ) : null}
        <div
          ref={attachViewport}
          className={cn('relative overflow-hidden bg-black', fullscreenSurface ? 'h-full w-full' : 'rounded-overlay')}
          style={fullscreenSurface ? undefined : { height: viewportSize.height }}
        >
          {/* Keep the frame in place in the DOM so floating it retains the live stream. */}
          <div
            className={cn(
              'h-full w-full',
              miniPlayer &&
                'fixed right-6 bottom-6 z-30 overflow-hidden rounded-panel border border-surface-border bg-black shadow-floating'
            )}
            style={
              miniPlayer
                ? {
                    width: `min(20rem, calc(40svh * ${aspectRatio}))`,
                    height: 'auto',
                    aspectRatio: `${Math.max(viewportSize.width, 1)} / ${Math.max(viewportSize.height, 1)}`
                  }
                : undefined
            }
          >
            <div
              className={miniPlayer ? 'absolute inset-0' : 'h-full w-full'}
              inert={Boolean(miniPlayer)}
            >
              <div
                className='h-full w-full'
                inert={!managed && Boolean(streamStatus?.blocking)}
                aria-hidden={(!managed && streamStatus?.blocking) || undefined}
              >
                {managed ? (
                  isFloating && (
                    <StateView
                      kind='not-applicable'
                      scope='immersive'
                      headingLevel={2}
                      icon={<IconPictureInPicture />}
                      title={t('minimized')}
                      description={t('minimizedDescription')}
                      actions={[{ label: t('returnToViewer'), onClick: () => pinnedViewer?.restore(applicationId) }]}
                    />
                  )
                ) : (
                  <DisplayViewerFrame
                    deviceId={applicationId}
                    key={`${surface.sessionId}:${frameGeneration}`}
                    src={surface.src}
                    keyboardCaptureEnabled={
                      viewerVisible && !miniPlayer && !streamStatus?.blocking && canControl && keyboardCaptureEnabled
                    }
                    isActive={!miniPlayer && !streamStatus?.blocking && active}
                    onActivate={compact || miniPlayer || streamStatus?.blocking ? undefined : onSelect}
                    clipboardSessionId={viewer.canClipboard && active ? surface.sessionId : undefined}
                    onDisplaySize={onDisplaySize}
                    onStreamMetrics={onStreamMetrics}
                    onStreamStatus={onStreamStatus}
                    surfaceId={surface.id}
                    fitDisplay={fit && fit.enabled && !miniPlayer}
                  />
                )}
              </div>
              {surface.kind === 'main' && !miniPlayer ? <ViewerPointOverlay deviceId={applicationId} /> : null}
              {!managed ? (
                <ViewerStreamOverlay
                  status={streamStatus}
                  retryError={retryError}
                  retryAction={{
                    label: t('retryDisplay'),
                    onClick: onRetry,
                    pending: isRetrying,
                    pendingLabel: t('reopening')
                  }}
                />
              ) : null}
            </div>
            {miniPlayer ? (
              <div className='absolute top-2 right-2'>
                <IconActionButton
                  label={t('closeMiniPlayer')}
                  onClick={miniPlayer}
                >
                  <IconX className='size-4' />
                </IconActionButton>
              </div>
            ) : null}
          </div>
        </div>
        {!compact && (
          <SurfaceChrome
            showName={showName}
            actions={chromeActions}
            surface={surface}
            fit={fit}
            isClosing={isClosing}
            isFullscreen={fullscreenSurface}
            streamStatus={streamStatus?.blocking ? undefined : streamStatus}
            onClose={onClose}
            onOpenPopout={onOpenPopout}
            onToggleFullscreen={() => {
              if (!managed || !pinnedViewer?.requestFullscreen(applicationId)) onToggleFullscreen()
            }}
          />
        )}
      </div>
      {controlsEnabled && !compact ? (
        <div
          className={cn(
            'w-[var(--viewer-rail-width)] shrink-0 overflow-y-auto transform-gpu scrollbar-none',
            multipleDisplays && !compactSwitcher && 'mt-(--viewer-display-header-space)'
          )}
          style={{ maxHeight: Math.max(32, workspaceHeight - 16 - displayHeaderSpace) }}
        >
          {isActive && !isFloating ? <ViewerControlBar /> : null}
        </div>
      ) : null}
      {fullscreenHost &&
        createPortal(
          <ViewerControlBar
            mode='floating'
            clipboard={
              viewer.canClipboard &&
              fullscreenHost instanceof HTMLElement && (
                <ViewerClipboard
                  key={surface.sessionId}
                  sessionId={surface.sessionId}
                  prefix={surface.clipboardPrefix}
                  portalContainer={fullscreenHost}
                  className='size-(--viewer-chrome-height)'
                />
              )
            }
          />,
          fullscreenHost
        )}
    </section>
  )
}
