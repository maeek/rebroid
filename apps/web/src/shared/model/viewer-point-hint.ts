/** A point on a device's screen, as fractions of its width and height. */
export type ViewerPoint = { x: number; y: number }

export type ViewerPointHint = {
  deviceId: string
  point: ViewerPoint | null
  picking: boolean
}

type PendingPick = { deviceId: string; resolve: (point: ViewerPoint | null) => void }

let hint: ViewerPointHint | null = null
let pendingPick: PendingPick | null = null
const listeners = new Set<() => void>()

const publish = (next: ViewerPointHint | null) => {
  hint = next
  for (const listener of listeners) listener()
}

/**
 * Where a step tried from the Workflows tab will act, drawn on that device's live screen. Only the latest hint shows.
 */
export const showViewerPointHint = (deviceId: string, point: ViewerPoint | null) =>
  publish({ deviceId, point, picking: pendingPick?.deviceId === deviceId })

export const clearViewerPointHint = (deviceId: string) => {
  if (hint?.deviceId !== deviceId) return
  cancelViewerPointPick()
  publish(null)
}

/** Waits for one click on the device's live screen; another request or a cancel ends it with null. */
export const requestViewerPointPick = (deviceId: string) => {
  cancelViewerPointPick()
  return new Promise<ViewerPoint | null>(resolve => {
    pendingPick = { deviceId, resolve }
    publish({ deviceId, point: hint?.deviceId === deviceId ? hint.point : null, picking: true })
  })
}

export const completeViewerPointPick = (deviceId: string, point: ViewerPoint) => {
  if (pendingPick?.deviceId !== deviceId) return
  const { resolve } = pendingPick
  pendingPick = null
  publish({ deviceId, point, picking: false })
  resolve(point)
}

export const cancelViewerPointPick = () => {
  if (!pendingPick) return
  const { resolve, deviceId } = pendingPick
  pendingPick = null
  if (hint?.deviceId === deviceId) publish({ ...hint, picking: false })
  resolve(null)
}

export const subscribeViewerPointHint = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const getViewerPointHint = () => hint
