import { createContext, useContext, useSyncExternalStore } from 'react'
import { clampConsoleHeight, consoleHeightCookie, defaultConsoleHeight, parseConsoleHeight } from './console-height'
import { consoleQualities, defaultConsoleQuality, type ConsoleQuality } from './console-quality'
import { scalingModes, type ConsoleScalingMode, type ConsoleScreenProtocol } from './console-session'
import type { ConsoleProtocol } from '@rebroid/core/virtual-machines/console'

export const consoleHeightKey = 'rebroid.console-player.height'
export const consoleScalingKey = 'rebroid.console-player.scaling'

export const consoleQualityKey = 'rebroid.console-player.quality'
export const consoleClipboardSyncKey = 'rebroid.console-player.clipboard-sync'
const remoteClipboardSyncKey = 'rebroid.console-player.remote-clipboard-sync'
const remoteDesktopScalingKey = 'rebroid.console-player.rdp-scaling'
const remoteDesktopSoundKey = 'rebroid.console-player.rdp-sound'
export const consoleProtocolKey = (hostId: string, uuid: string) => `rebroid.console-player.protocol.${hostId}/${uuid}`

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

/** The height that gives a guest of this size the page width, within the allowed range. */
export const heightForAspect = (width: number, guest: { width: number; height: number }, max: number) =>
  guest.width > 0 ? clampConsoleHeight((width * guest.height) / guest.width, max) : null

const listeners = new Set<() => void>()
let memoryHeight: number | null = null
/** What a browser without storage chose, by key. */
const memoryChoices = new Map<string, string>()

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

/**
 * A stored choice between a few values: `initial` until the browser's storage is read, and while the stored value is
 * not among `values`, such as a connection that was deleted.
 */
export const useStoredChoice = <Value extends string>(key: string, values: readonly Value[], initial: Value) => {
  const choice = useSyncExternalStore(
    subscribe,
    () => {
      const stored = read(key) ?? memoryChoices.get(key)
      return values.find(value => value === stored) ?? initial
    },
    () => initial
  )
  const choose = (next: Value) => {
    if (write(key, next)) memoryChoices.delete(key)
    else memoryChoices.set(key, next)
    notify()
  }
  return [choice, choose] as const
}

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
export const useRemembersConnection = (hostId: string, uuid: string) => {
  const key = consoleProtocolKey(hostId, uuid)
  return useSyncExternalStore(
    subscribe,
    () => (read(key) ?? memoryChoices.get(key) ?? '').startsWith('link:'),
    () => false
  )
}

/** Whether Remote Desktop plays the guest's sound. */
export const useRemoteDesktopSound = () => {
  const [choice, choose] = useStoredChoice(remoteDesktopSoundKey, ['on', 'off'], 'on')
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
