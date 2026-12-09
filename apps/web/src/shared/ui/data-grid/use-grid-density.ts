'use client'

import { useSyncExternalStore } from 'react'

export type DataGridDensity = 'comfortable' | 'compact'

const storageKey = 'rebroid.grid-density'
const changeEvent = 'rebroid-grid-density'

const read = (): DataGridDensity => {
  try {
    return window.localStorage.getItem(storageKey) === 'compact' ? 'compact' : 'comfortable'
  } catch {
    return 'comfortable'
  }
}

const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(changeEvent, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(changeEvent, onChange)
  }
}

/** One row density for every grid, remembered in this browser. */
export const useGridDensity = () => useSyncExternalStore(subscribe, read, () => 'comfortable' as const)

export const setGridDensity = (density: DataGridDensity) => {
  try {
    if (density === 'compact') window.localStorage.setItem(storageKey, density)
    else window.localStorage.removeItem(storageKey)
  } catch {
    // Storage can be unavailable (private mode, quota); the choice then lasts until reload.
  }
  window.dispatchEvent(new Event(changeEvent))
}
