'use client'

import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'

const storageKeyPrefix = 'rebroid.external-viewer-display.'

export const setExternalViewerDisplay = (deviceId: string, display: ExternalViewerDisplay) =>
  storeChoice(storageKeyPrefix + deviceId, display)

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
