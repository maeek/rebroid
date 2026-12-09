'use client'

import { useSyncExternalStore } from 'react'

/**
 * Remembers each device's screen shape (width / height) from its last preview, so a stopped tablet keeps its
 * landscape frame instead of falling back to a phone silhouette.
 */
const storageKey = 'rebroid-device-screen-ratios'
const listeners = new Set<() => void>()
let cache: Record<string, number> | undefined

const isRatio = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0.2 && value < 5

function read(): Record<string, number> {
  if (cache) return cache
  cache = {}
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}')
    if (parsed && typeof parsed === 'object')
      for (const [id, ratio] of Object.entries(parsed)) if (isRatio(ratio)) cache[id] = ratio
  } catch {
    // Storage can be unavailable or hold a foreign value; start empty.
  }
  return cache
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== storageKey) return
    cache = undefined
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Records a measured screen shape; rounding keeps tiny capture differences from re-rendering every tile. */
export function rememberDeviceScreenRatio(deviceId: string, width: number, height: number) {
  if (!width || !height) return
  const ratio = Math.round((width / height) * 1000) / 1000
  if (!isRatio(ratio) || read()[deviceId] === ratio) return
  cache = { ...read(), [deviceId]: ratio }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(cache))
  } catch {
    // Keep the in-memory value when storage is full or blocked.
  }
  for (const listener of listeners) listener()
}

/** The screen shape for a device: a known display size wins, then the last measured preview. */
export function useDeviceScreenRatio(
  deviceId: string | undefined,
  displaySize?: { width: number; height: number } | null
) {
  const remembered = useSyncExternalStore(
    subscribe,
    () => (deviceId ? read()[deviceId] : undefined),
    () => undefined
  )
  return resolveDeviceScreenRatio(remembered, displaySize)
}

const noRatios: Record<string, number> = {}

/** Every remembered screen shape, for layouts that place many devices at once. */
export function useDeviceScreenRatios() {
  return useSyncExternalStore(subscribe, read, () => noRatios)
}

/** A known display size wins over the last measured preview. */
export function resolveDeviceScreenRatio(
  remembered: number | undefined,
  displaySize?: { width: number; height: number } | null
) {
  if (displaySize?.width && displaySize.height) return displaySize.width / displaySize.height
  return remembered
}

export function resetDeviceScreenRatios() {
  cache = undefined
}
