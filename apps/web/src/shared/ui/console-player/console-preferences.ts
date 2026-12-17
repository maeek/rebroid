import { useSyncExternalStore } from 'react'
import { scalingModes, type ConsoleScalingMode } from './console-session'

export const consoleHeightKey = 'rebroid.console-player.height'
export const consoleScalingKey = 'rebroid.console-player.scaling'

export const minConsoleHeight = 240
const defaultConsoleHeight = 480
export const consoleHeightStep = 24

/** The tallest the player gets: the viewport height less the page header. */
export const maxConsoleHeight = (viewportHeight: number, headerHeight: number) =>
  Math.max(minConsoleHeight, Math.floor(viewportHeight - headerHeight))

export const clampConsoleHeight = (height: number, max: number) =>
  Math.min(Math.max(Math.round(height), minConsoleHeight), Math.max(max, minConsoleHeight))

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked or full; the preference then lasts for this page only.
  }
}

const readStoredConsoleHeight = () => {
  const value = Number(read(consoleHeightKey))
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

const storeConsoleHeight = (height: number) => write(consoleHeightKey, String(Math.round(height)))

const readStoredConsoleScaling = (): ConsoleScalingMode | null => {
  const value = read(consoleScalingKey)
  return scalingModes.find(mode => mode === value) ?? null
}

const storeConsoleScaling = (mode: ConsoleScalingMode) => write(consoleScalingKey, mode)

/** The height that gives a guest of this size the page width, within the allowed range. */
export const heightForAspect = (width: number, guest: { width: number; height: number }, max: number) =>
  guest.width > 0 ? clampConsoleHeight((width * guest.height) / guest.width, max) : null

const listeners = new Set<() => void>()
let memoryHeight: number | null = null
let memoryScaling: ConsoleScalingMode | null = null

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** Forgets what this page remembered while storage was unavailable. */
export const resetConsolePreferencesForTests = () => {
  memoryHeight = null
  memoryScaling = null
}

const notify = () => {
  for (const listener of listeners) listener()
}

/** The player's stored height; the default until the browser's storage is read. */
export const useConsoleHeight = () => {
  const height = useSyncExternalStore(
    subscribe,
    () => readStoredConsoleHeight() ?? memoryHeight ?? defaultConsoleHeight,
    () => defaultConsoleHeight
  )
  const setHeight = (next: number) => {
    memoryHeight = Math.round(next)
    storeConsoleHeight(next)
    notify()
  }
  return [height, setHeight] as const
}

/** The player's stored scaling mode: Fit until the browser's storage is read. */
export const useConsoleScaling = () => {
  const scaling = useSyncExternalStore(
    subscribe,
    () => readStoredConsoleScaling() ?? memoryScaling ?? 'fit',
    () => 'fit' as const
  )
  const setScaling = (next: ConsoleScalingMode) => {
    memoryScaling = next
    storeConsoleScaling(next)
    notify()
  }
  return [scaling, setScaling] as const
}
