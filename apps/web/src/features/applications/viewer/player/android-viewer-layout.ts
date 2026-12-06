import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/android-application-core/redroid-runtime'
import { getProtectedViewerShellUrl } from '@/features/applications/viewer/display/display-viewer-url'
import { cn } from '@/lib/utils'
import type { ViewerOrientation } from './android-viewer'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'

type ViewerFrameLayout = {
  aspectRatio: string
  fullscreenHeight: string
  fullscreenMaxHeight: string
  fullscreenMaxWidth: string
  fullscreenWidth: string
  nonFullscreenMaxHeight: string
  nonFullscreenMaxWidth: string
  nonFullscreenWidth: string
}

const getViewerFrameSize = (app: AppDefinition | undefined, orientation: ViewerOrientation) => {
  const display = getRedroidDisplayDimensionsFromArgs(app?.containerArgs)
  const naturalLandscape = display.width >= display.height
  const isLandscape = orientation === 'landscape'

  return {
    width: isLandscape === naturalLandscape ? display.width : display.height,
    height: isLandscape === naturalLandscape ? display.height : display.width
  }
}

export const getViewerFrameLayout = (
  app: AppDefinition | undefined,
  orientation: ViewerOrientation
): ViewerFrameLayout => {
  const { width, height } = getViewerFrameSize(app, orientation)
  return viewerFrameLayoutForSize(width, height)
}

export const viewerFrameLayoutForSize = (width: number, height: number): ViewerFrameLayout => {
  const aspectRatioValue = width / height
  const nonFullscreenMaxHeight = 'var(--app-viewer-height)'
  const nonFullscreenMaxWidth = '100%'
  const fullscreenMaxHeight = '100dvh'
  const fullscreenMaxWidth = '100dvw'

  return {
    aspectRatio: `${width} / ${height}`,
    fullscreenHeight: `min(${fullscreenMaxHeight}, calc(${fullscreenMaxWidth} / ${aspectRatioValue}))`,
    fullscreenMaxHeight,
    fullscreenMaxWidth,
    fullscreenWidth: `min(${fullscreenMaxWidth}, calc(${fullscreenMaxHeight} * ${aspectRatioValue}))`,
    nonFullscreenMaxHeight,
    nonFullscreenMaxWidth,
    nonFullscreenWidth: `min(100%, ${nonFullscreenMaxWidth}, calc(${nonFullscreenMaxHeight} * ${aspectRatioValue}))`
  }
}

const isReadyViewerApp = (app?: AppDefinition): app is AppDefinition =>
  Boolean(app?.id && app.running && app.status === 'running')

export const getViewerSrc = (app: AppDefinition | undefined, viewerSettings: ViewerSettings | undefined) =>
  isReadyViewerApp(app) ? getProtectedViewerShellUrl(app.id, viewerSettings) : null

const selectFullscreenValue = <T>(fullscreen: boolean | undefined, fullscreenValue: T, standardValue: T) =>
  fullscreen ? fullscreenValue : standardValue

export const getViewerFrameStyle = (layout: ViewerFrameLayout, fullscreen?: boolean) => ({
  aspectRatio: layout.aspectRatio,
  height: selectFullscreenValue(fullscreen, layout.fullscreenHeight, undefined),
  maxHeight: selectFullscreenValue(fullscreen, layout.fullscreenMaxHeight, layout.nonFullscreenMaxHeight),
  maxWidth: selectFullscreenValue(fullscreen, layout.fullscreenMaxWidth, layout.nonFullscreenMaxWidth),
  width: selectFullscreenValue(fullscreen, layout.fullscreenWidth, layout.nonFullscreenWidth)
})

export const getViewerFrameClassName = (fullscreen?: boolean) =>
  cn('flex w-full flex-col gap-(--viewer-chrome-gap) transition-all duration-150', {
    'h-full max-h-full max-w-full': fullscreen
  })
