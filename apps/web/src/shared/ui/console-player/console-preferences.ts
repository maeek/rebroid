import { createContext, useContext, useSyncExternalStore } from 'react'
import { clampConsoleHeight, consoleHeightCookie, defaultConsoleHeight, parseConsoleHeight } from './console-height'
import { scalingModes, type ConsoleScalingMode } from './console-session'

export const consoleHeightKey = 'rebroid.console-player.height'
export const consoleScalingKey = 'rebroid.console-player.scaling'

export const consoleHeightStep = 24

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Whether the browser kept the value. Storage can be blocked or full, and the preference then lasts for this page only. */
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

const readStoredConsoleHeight = () => parseConsoleHeight(read(consoleHeightKey))

const writeHeightCookie = (height: number) => {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${consoleHeightCookie}=${height}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
}

const storeConsoleHeight = (height: number) => {
  writeHeightCookie(Math.round(height))
  return write(consoleHeightKey, String(Math.round(height)))
}

/** Tells the server the height this browser has stored, where it read another one or none. */
export const shareConsoleHeight = (known: number | null) => {
  const stored = readStoredConsoleHeight()
  if (stored !== null && stored !== known) writeHeightCookie(stored)
}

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

const notify = () => {
  for (const listener of listeners) listener()
}

/** The height the server read, for the time until the browser's storage is read. */
export const InitialConsoleHeightContext = createContext(defaultConsoleHeight)

/** The player's stored height. */
export const useConsoleHeight = () => {
  const initial = useContext(InitialConsoleHeightContext)
  const height = useSyncExternalStore(
    subscribe,
    () => readStoredConsoleHeight() ?? memoryHeight ?? initial,
    () => initial
  )
  const setHeight = (next: number) => {
    memoryHeight = storeConsoleHeight(next) ? null : Math.round(next)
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
    memoryScaling = storeConsoleScaling(next) ? null : next
    notify()
  }
  return [scaling, setScaling] as const
}
