'use client'

import type { ReactNode } from 'react'
import { ViewerActionBar } from '@/features/applications/viewer/components/viewer-action-bar'
import {
  getViewerFrameLayout,
  getViewerFrameStyle,
  viewerFrameClassName
} from '@/features/applications/viewer/player/android-viewer-layout'
import { ViewerPlaceholderScreen } from '@/features/applications/viewer/player/viewer-placeholder-screen'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

type AppViewerProps = {
  chrome?: ReactNode
  app?: AppDefinition
  unavailableContent?: ReactNode
  canStart?: boolean
  isStarting?: boolean
  onStart?: () => void
}

/** The display frame of an app that is not streaming: its status, or why its display is unavailable. */
export const AppViewer = ({
  app,
  chrome,
  unavailableContent,
  canStart = false,
  isStarting = false,
  onStart
}: AppViewerProps) => (
  <div
    data-viewer-frame
    className={viewerFrameClassName}
    onContextMenu={event => event.preventDefault()}
    style={getViewerFrameStyle(getViewerFrameLayout(app))}
  >
    <div className='relative min-h-0 flex-1 overflow-hidden rounded-overlay bg-black'>
      {unavailableContent ? (
        <div className='absolute inset-0 flex items-center-safe overflow-y-auto transform-gpu bg-background'>
          {unavailableContent}
        </div>
      ) : (
        <ViewerPlaceholderScreen
          app={app}
          canStart={canStart}
          isStarting={isStarting}
          onStart={onStart}
        />
      )}
    </div>
    {chrome ? <ViewerActionBar>{chrome}</ViewerActionBar> : null}
  </div>
)
