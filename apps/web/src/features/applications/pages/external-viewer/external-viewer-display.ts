'use client'

import { useSyncExternalStore } from 'react'
import { externalViewerDisplays, type ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const storageKeyPrefix = 'rebroid.external-viewer-display.'
const changeEvent = 'rebroid-external-viewer-display'

const read = (deviceId: string): ExternalViewerDisplay | null => {
  try {
    const value = window.localStorage.getItem(storageKeyPrefix + deviceId)
    return externalViewerDisplays.find(display => display === value) ?? null
  } catch {
    // Storage can be unavailable (private mode); the viewer then uses its default.
    return null
  }
}

const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(storageKeyPrefix)) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(changeEvent, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(changeEvent, onChange)
  }
}

export const setExternalViewerDisplay = (deviceId: string, display: ExternalViewerDisplay) => {
  try {
    window.localStorage.setItem(storageKeyPrefix + deviceId, display)
  } catch {
    // Storage can be unavailable (private mode, quota); the choice then lasts until reload.
  }
  window.dispatchEvent(new Event(changeEvent))
}

type DisplayCapabilities = Pick<ExternalDevice['connection'], 'desktopMode' | 'virtualDisplays'>

/**
 * The displays a verified connection can open, in the order to offer them. DeX
 * already runs on the only extra display a phone gets, so DeX phones are not
 * offered a plain second display as well.
 */
export const externalViewerDisplayChoices = ({
  desktopMode,
  virtualDisplays
}: DisplayCapabilities): ExternalViewerDisplay[] => {
  if (desktopMode === 'samsung-dex') return ['dex', 'phone']
  if (virtualDisplays) return ['phone', 'second']
  return ['phone']
}

/**
 * The display an external viewer opens and the displays it may switch to.
 * A DeX-capable device waits for a choice (display is null), so nothing streams
 * before it. Every other device opens the phone screen unless this browser
 * chose its second display.
 */
export const useExternalViewerDisplay = (deviceId: string, capabilities: DisplayCapabilities) => {
  const stored = useSyncExternalStore(
    subscribe,
    () => read(deviceId),
    () => null
  )
  const choices = externalViewerDisplayChoices(capabilities)
  const chosen = stored && choices.includes(stored) ? stored : null
  const display = capabilities.desktopMode === 'samsung-dex' ? chosen : (chosen ?? 'phone')
  return { display, choices }
}
