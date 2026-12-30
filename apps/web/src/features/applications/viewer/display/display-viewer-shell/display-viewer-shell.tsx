'use client'

import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useDisplayViewerContext } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import {
  AddVirtualDisplay,
  DisplaySwitcher
} from '@/features/applications/viewer/display/display-viewer-shell/surface/display-switcher'
import { MobileDisplaySelector } from '@/features/applications/viewer/display/display-viewer-shell/surface/mobile-display-selector'
import { StreamStatusIndicator } from '@/features/applications/viewer/display/display-viewer-shell/surface/surface-chrome'
import { SurfacePanel } from '@/features/applications/viewer/display/display-viewer-shell/surface/surface-panel'
import { MobileViewerControls } from '@/features/applications/viewer/display/viewer-control-bar/mobile/mobile-viewer-controls'
import { ViewerControlProvider } from '@/features/applications/viewer/display/viewer-control-bar/viewer-control-context'
import { usePinnedViewer } from '@/features/applications/viewer/mini-player/pinned-viewer-context'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { DisplayViewerLayout } from './display-viewer-layout'
import { useViewerMiniPlayer } from './hooks/use-viewer-mini-player'
import { DisplayFitButton } from './surface/display-fit-button'
import { ViewerClipboard } from './surface/viewer-clipboard'

type DisplayViewerShellProps = {
  className?: string
  streamingSettings?: ReactNode
  /** Controls shown above the display, such as a choice between a device's displays. */
  toolbarActions?: ReactNode
  miniPlayerEnabled?: boolean
}

export const DisplayViewerShell = (props: DisplayViewerShellProps) => (
  <ViewerControlProvider>
    <DisplayViewerShellContent {...props} />
  </ViewerControlProvider>
)

export const DisplayViewerShellContent = ({
  className,
  streamingSettings,
  toolbarActions,
  miniPlayerEnabled = false,
  allowVirtualDisplays = true
}: DisplayViewerShellProps & { allowVirtualDisplays?: boolean }) => {
  const { isFeatureEnabled } = useFeatureFlags()
  const virtualDisplaysEnabled = allowVirtualDisplays && isFeatureEnabled('feature.display-virtual')
  const {
    activeSurface,
    applicationId,
    canControl,
    canClipboard,
    compact,
    compactSwitcher,
    controlsEnabled,
    displayFits,
    handleWorkspaceScroll,
    multipleDisplays,
    orderedSurfaces,
    scrollContainerRef,
    setActiveSurfaceId,
    streamStatuses,
    viewerActions
  } = useDisplayViewerContext()
  const canAddDisplay =
    virtualDisplaysEnabled && canControl && orderedSurfaces.length === 1 && activeSurface?.kind === 'main'
  const { anchorRef, floating, dockPlayer } = useViewerMiniPlayer(miniPlayerEnabled && !compact)
  const headerSlot = useContext(ViewerTopBar)?.tools
  const pinnedViewer = usePinnedViewer()
  const status = activeSurface ? streamStatuses[activeSurface.id] : undefined
  const activeFit = activeSurface && displayFits.get(activeSurface.id)
  const selector = compact && <MobileDisplaySelector canAddDisplay={canAddDisplay} />

  return (
    <DisplayViewerLayout
      className={className}
      scrollRef={scrollContainerRef}
      onScroll={handleWorkspaceScroll}
      multipleDisplays={multipleDisplays}
      compact={compact}
      stageNotice={compact && status && !status.blocking ? <StreamStatusIndicator status={status} /> : null}
      bottomControls={
        compact &&
        activeSurface && (
          <MobileViewerControls
            controlsEnabled={controlsEnabled}
            onFullscreen={() =>
              activeSurface.kind === 'main' && (pinnedViewer?.requestFullscreen(applicationId) ?? false)
            }
            clipboard={
              canClipboard && (
                <ViewerClipboard
                  key={activeSurface.sessionId}
                  sessionId={activeSurface.sessionId}
                  prefix={activeSurface.clipboardPrefix}
                  className='size-11'
                />
              )
            }
            actions={
              <>
                {activeFit ? <DisplayFitButton fit={activeFit} /> : null}
                {streamingSettings}
              </>
            }
          />
        )
      }
      switcher={
        compactSwitcher && (
          <DisplaySwitcher
            activeSurfaceId={activeSurface?.id}
            surfaces={orderedSurfaces}
            onSelect={setActiveSurfaceId}
          />
        )
      }
      toolbar={
        <>
          {miniPlayerEnabled ? (
            <div
              ref={anchorRef}
              aria-hidden='true'
              className='pointer-events-none absolute top-0 size-px'
            />
          ) : null}
          {headerSlot && selector ? createPortal(selector, headerSlot) : null}
          {!headerSlot && selector ? <div className='flex shrink-0 justify-end px-2'>{selector}</div> : null}
          {toolbarActions ? <div className='flex shrink-0 items-center px-2 pt-2'>{toolbarActions}</div> : null}
          {!compact && canAddDisplay ? (
            <AddVirtualDisplay
              pending={viewerActions.isAddingDisplay}
              onAdd={viewerActions.addDisplay}
            />
          ) : null}
        </>
      }
    >
      {orderedSurfaces.map(surface => (
        <SurfacePanel
          key={surface.id}
          surface={surface}
          showName={!multipleDisplays && surface.kind === 'virtual'}
          chromeActions={
            <>
              {canClipboard && surface.id === activeSurface?.id && (
                <ViewerClipboard
                  key={surface.sessionId}
                  sessionId={surface.sessionId}
                  prefix={surface.clipboardPrefix}
                />
              )}
              {surface.kind === 'main' ? streamingSettings : null}
            </>
          }
          onDockMiniPlayer={floating && surface.id === activeSurface?.id ? dockPlayer : undefined}
        />
      ))}
    </DisplayViewerLayout>
  )
}
