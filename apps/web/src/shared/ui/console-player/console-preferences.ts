import { useStoredChoice, useStoredText } from '@/hooks/use-stored-choice'
import { consoleQualities, defaultConsoleQuality, type ConsoleQuality } from './console-quality'
import { scalingModes, type ConsoleScalingMode, type ConsoleScreenProtocol } from './console-session'
import type { ConsoleProtocol } from '@rebroid/core/virtual-machines/console'

export const consoleScalingKey = 'rebroid.console-player.scaling'

export const consoleQualityKey = 'rebroid.console-player.quality'
export const consoleClipboardSyncKey = 'rebroid.console-player.clipboard-sync'
const remoteClipboardSyncKey = 'rebroid.console-player.remote-clipboard-sync'
const remoteDesktopScalingKey = 'rebroid.console-player.rdp-scaling'
/** Its name is from when only Remote Desktop had sound. */
const soundKey = 'rebroid.console-player.rdp-sound'
export const consoleProtocolKey = (hostId: string, uuid: string) => `rebroid.console-player.protocol.${hostId}/${uuid}`

/** The player's stored scaling mode. Remote Desktop has its own, and its guests take the size of the screen. */
export const useConsoleScaling = (protocol: ConsoleScreenProtocol = 'vnc') =>
  useStoredChoice<ConsoleScalingMode>(
    protocol === 'rdp' ? remoteDesktopScalingKey : consoleScalingKey,
    scalingModes,
    protocol === 'rdp' ? 'resize' : 'fit'
  )

/** A way to see a machine: its console, its own Remote Desktop, or a connection linked to it. */
export type ConsoleChoice = ConsoleProtocol | `link:${string}`

/**
 * How this browser last opened a machine's screen, out of the `choices` it has now. `consoleProtocolKey` is the key of
 * both, so a machine keeps its choice when the first connection is linked to it.
 */
export const useConsoleChoice = (hostId: string, uuid: string, choices: readonly ConsoleChoice[]) =>
  useStoredChoice<ConsoleChoice>(consoleProtocolKey(hostId, uuid), choices, 'vnc')

/** Whether this browser last opened a linked connection, so a page can wait for the list that still has it, or not. */
export const useRemembersConnection = (hostId: string, uuid: string) =>
  useStoredText(consoleProtocolKey(hostId, uuid))?.startsWith('link:') ?? false

/** Whether this browser plays the sound of machines. */
export const useConsoleSound = () => {
  const [choice, choose] = useStoredChoice(soundKey, ['on', 'off'], 'on')
  return [choice === 'on', (on: boolean) => choose(on ? 'on' : 'off')] as const
}

/** The player's stored quality. It belongs to the browser, as its connection does. */
export const useConsoleQuality = () =>
  useStoredChoice<ConsoleQuality>(consoleQualityKey, consoleQualities, defaultConsoleQuality)

/**
 * Whether the browser's and the guest's clipboard are kept the same. A computer that Rebroid does not manage gets what
 * the browser holds only after a person turned it on.
 */
export const useConsoleClipboardSync = (remote = false) => {
  const [choice, choose] = useStoredChoice(
    remote ? remoteClipboardSyncKey : consoleClipboardSyncKey,
    ['on', 'off'],
    remote ? 'off' : 'on'
  )
  return [choice === 'on', (on: boolean) => choose(on ? 'on' : 'off')] as const
}
