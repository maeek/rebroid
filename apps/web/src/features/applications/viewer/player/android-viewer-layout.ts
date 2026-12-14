import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

type ViewerFrameLayout = { aspectRatio: string; width: string }

const viewerMaxHeight = 'var(--app-viewer-height)'

export const viewerFrameLayoutForSize = (width: number, height: number): ViewerFrameLayout => ({
  aspectRatio: `${width} / ${height}`,
  width: `min(100%, calc(${viewerMaxHeight} * ${width / height}))`
})

/** The frame of the app's display in its natural orientation. */
export const getViewerFrameLayout = (app: AppDefinition | undefined) => {
  const display = getRedroidDisplayDimensionsFromArgs(app?.containerArgs)
  return viewerFrameLayoutForSize(display.width, display.height)
}

export const getViewerFrameStyle = (layout: ViewerFrameLayout) => ({
  aspectRatio: layout.aspectRatio,
  maxHeight: viewerMaxHeight,
  maxWidth: '100%',
  width: layout.width
})

export const viewerFrameClassName = 'flex w-full flex-col gap-(--viewer-chrome-gap) transition-all duration-150'
