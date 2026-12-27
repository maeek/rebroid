import { useSyncExternalStore } from 'react'
import { defaultStreamQuality, streamQualities, type StreamQuality } from './stream-quality'
import { isStreamSize, type StreamSize } from './stream-size'

export const streamQualityKey = 'rebroid.stream-frame.quality'
const streamSizeKey = 'rebroid.stream-frame.size'
const streamSoundKey = 'rebroid.stream-frame.sound'
const streamVolumeKey = 'rebroid.stream-frame.volume'
export const streamClipboardKey = 'rebroid.stream-frame.clipboard'
export const streamClipboardSendKey = 'rebroid.stream-frame.clipboard-send'

const listeners = new Set<() => void>()
/** What a browser without storage chose, by key. */
const memory = new Map<string, string>()

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

const read = (key: string) => {
  try {
    return memory.get(key) ?? window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const store = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
    memory.delete(key)
  } catch {
    memory.set(key, value)
  }
  for (const listener of listeners) listener()
}

const useStored = (key: string) =>
  useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null
  )

/** The preferences belong to the browser, as its connection, its speakers and its clipboard do. */
export const useStreamQuality = () => {
  const stored = useStored(streamQualityKey)
  const quality = streamQualities.find(value => value === stored) ?? defaultStreamQuality
  return [quality, (next: StreamQuality) => store(streamQualityKey, next)] as const
}

/** The size of the container's screen. It follows the room on the page until the person picks one. */
export const useStreamSize = () => {
  const stored = useStored(streamSizeKey)
  const size: StreamSize = isStreamSize(stored) ? stored : 'auto'
  return [size, (next: StreamSize) => store(streamSizeKey, next)] as const
}

export const useStreamSound = () =>
  [useStored(streamSoundKey) !== 'off', (on: boolean) => store(streamSoundKey, on ? 'on' : 'off')] as const

/** The volume in percent. */
export const useStreamVolume = () => {
  const stored = useStored(streamVolumeKey)
  const volume = stored === null || !/^\d{1,3}$/.test(stored) ? 100 : Math.min(Number(stored), 100)
  return [volume, (next: number) => store(streamVolumeKey, String(Math.round(next)))] as const
}

/** Whether text that a container copies goes to the clipboard of the browser. Off until the person turns it on. */
export const useStreamClipboard = () =>
  [useStored(streamClipboardKey) === 'on', (on: boolean) => store(streamClipboardKey, on ? 'on' : 'off')] as const

/** Whether text on the clipboard of the browser goes to the container with the focus. Off until the person turns it on. */
export const useStreamClipboardSend = () =>
  [
    useStored(streamClipboardSendKey) === 'on',
    (on: boolean) => store(streamClipboardSendKey, on ? 'on' : 'off')
  ] as const
