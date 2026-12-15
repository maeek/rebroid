export const viewerPlacementCookie = 'rebroid-viewer-placement'

export type ViewerPlacement = 'right' | 'top'

export const viewerPlacementOptions = [{ value: 'right' }, { value: 'top' }] as const

export const isViewerPlacement = (value: unknown): value is ViewerPlacement => value === 'right' || value === 'top'
