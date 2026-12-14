/**
 * Lets any page ask for a managed device's live display in the mini player, without depending on the viewer. The
 * pinned viewer provider listens; when nothing listens, or the screen is too narrow for a mini player, nothing opens.
 */
type MiniPlayerListener = (deviceId: string) => boolean

const listeners = new Set<MiniPlayerListener>()

/** Asks for the device's display in the mini player. Returns whether a listener took the request. */
export const requestMiniPlayer = (deviceId: string) => {
  let accepted = false
  for (const listener of listeners) accepted = listener(deviceId) || accepted
  return accepted
}

export const onMiniPlayerRequest = (listener: MiniPlayerListener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
