import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import { defaultStreamQuality, streamQualities, type StreamQuality } from './stream-quality'
import { isStreamSize, type StreamSize } from './stream-size'

export const streamQualityKey = 'rebroid.stream-frame.quality'
const streamSizeKey = 'rebroid.stream-frame.size'
const streamSoundKey = 'rebroid.stream-frame.sound'
const streamVolumeKey = 'rebroid.stream-frame.volume'
export const streamClipboardKey = 'rebroid.stream-frame.clipboard'
export const streamClipboardSendKey = 'rebroid.stream-frame.clipboard-send'

/** The preferences belong to the browser, as its connection, its speakers and its clipboard do. */
export const useStreamQuality = () => {
  const stored = useStoredText(streamQualityKey)
  const quality = streamQualities.find(value => value === stored) ?? defaultStreamQuality
  return [quality, (next: StreamQuality) => storeChoice(streamQualityKey, next)] as const
}

/** The size of the container's screen. It follows the room on the page until the person picks one. */
export const useStreamSize = () => {
  const stored = useStoredText(streamSizeKey)
  const size: StreamSize = isStreamSize(stored) ? stored : 'auto'
  return [size, (next: StreamSize) => storeChoice(streamSizeKey, next)] as const
}

export const useStreamSound = () =>
  [useStoredText(streamSoundKey) !== 'off', (on: boolean) => storeChoice(streamSoundKey, on ? 'on' : 'off')] as const

/** The volume in percent. */
export const useStreamVolume = () => {
  const stored = useStoredText(streamVolumeKey)
  const volume = stored === null || !/^\d{1,3}$/.test(stored) ? 100 : Math.min(Number(stored), 100)
  return [volume, (next: number) => storeChoice(streamVolumeKey, String(Math.round(next)))] as const
}

/** Whether text that a container copies goes to the clipboard of the browser. Off until the person turns it on. */
export const useStreamClipboard = () =>
  [
    useStoredText(streamClipboardKey) === 'on',
    (on: boolean) => storeChoice(streamClipboardKey, on ? 'on' : 'off')
  ] as const

/** Whether text on the clipboard of the browser goes to the container with the focus. Off until the person turns it on. */
export const useStreamClipboardSend = () =>
  [
    useStoredText(streamClipboardSendKey) === 'on',
    (on: boolean) => storeChoice(streamClipboardSendKey, on ? 'on' : 'off')
  ] as const
