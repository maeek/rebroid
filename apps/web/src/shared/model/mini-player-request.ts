/**
 * Lets any page ask for a device's live display in the mini player, without depending on the viewer. The pinned viewer
 * provider listens; when nothing listens, nothing opens.
 */
export type MiniPlayerTarget = { kind: 'managed' | 'external'; id: string }

type MiniPlayerListener = (target: MiniPlayerTarget) => boolean

const listeners = new Set<MiniPlayerListener>()

/** Asks for the device's display in the mini player. Returns whether a listener took the request. */
export const requestMiniPlayer = (target: MiniPlayerTarget) => {
  let accepted = false
  for (const listener of listeners) accepted = listener(target) || accepted
  return accepted
}

export const onMiniPlayerRequest = (listener: MiniPlayerListener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
