'use client'

import { offersAndroidDesktop } from '@rebroid/core/android/android-device'
import { storeChoice, useStoredChoice, useStoredText } from '@/hooks/use-stored-choice'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'

const storageKeyPrefix = 'rebroid.external-viewer-display.'

export const setExternalViewerDisplay = (deviceId: string, display: ExternalViewerDisplay) =>
  storeChoice(storageKeyPrefix + deviceId, display)

const desktopModeKeyPrefix = 'rebroid.external-viewer-desktop-mode.'

/**
 * Whether the second display of a device shows the desktop of Android, and how
 * to change that. Off until this browser turns it on, since apps then open in
 * windows. Older versions of Android do not offer it.
 */
export const useExternalViewerDesktopMode = (
  deviceId: string,
  display: ExternalViewerDisplay | null,
  capabilities: Pick<ExternalDevice['connection'], 'virtualDisplays' | 'profile'>
) => {
  const [stored, store] = useStoredChoice(desktopModeKeyPrefix + deviceId, ['off', 'on'], 'off')
  const offered = display === 'second' && offersAndroidDesktop(capabilities)
  return {
    offered,
    desktopMode: offered && stored === 'on',
    setDesktopMode: (enabled: boolean) => store(enabled ? 'on' : 'off')
  }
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
  const stored = useStoredText(storageKeyPrefix + deviceId)
  const choices = externalViewerDisplayChoices(capabilities)
  const chosen = choices.find(choice => choice === stored) ?? null
  const display = capabilities.desktopMode === 'samsung-dex' ? chosen : (chosen ?? 'phone')
  return { display, choices }
}
