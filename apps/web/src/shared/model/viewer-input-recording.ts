import type { RecordedViewerInput } from '@rebroid/core/android/viewer-input-recording'

type Recording = { deviceId: string; onInput: (input: RecordedViewerInput) => void }

let recording: Recording | null = null
const listeners = new Set<() => void>()

const publish = (next: Recording | null) => {
  recording = next
  for (const listener of listeners) listener()
}

/**
 * Asks the device's live screen to report the input it forwards until the returned stop runs. One device records at
 * a time; starting another recording stops the previous one.
 */
export const startViewerInputRecording = (deviceId: string, onInput: (input: RecordedViewerInput) => void) => {
  const current = { deviceId, onInput }
  publish(current)
  return () => {
    if (recording === current) publish(null)
  }
}

/** The device being recorded, if any. */
export const getRecordingDeviceId = () => recording?.deviceId ?? null

export const subscribeViewerInputRecording = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const reportViewerRecordedInput = (deviceId: string, input: RecordedViewerInput) => {
  if (recording?.deviceId === deviceId) recording.onInput(input)
}
