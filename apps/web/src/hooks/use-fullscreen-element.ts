import { useSyncExternalStore } from 'react'

const subscribe = (onChange: () => void) => {
  document.addEventListener('fullscreenchange', onChange)
  return () => document.removeEventListener('fullscreenchange', onChange)
}

/** The element that fills the screen, or null. Only what is inside it can be seen. */
export const useFullscreenElement = () =>
  useSyncExternalStore(
    subscribe,
    () => document.fullscreenElement ?? null,
    () => null
  )
