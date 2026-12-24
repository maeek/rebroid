export const streamQualities = ['low-latency', 'sharp', 'balanced', 'save-data'] as const
export type StreamQuality = (typeof streamQualities)[number]

export const defaultStreamQuality: StreamQuality = 'balanced'

type StreamEncoder = 'h264enc' | 'jpeg'
export type StreamSettings = {
  /** Mbit/s. */
  bitrate: number
  /** Frames a second. */
  framerate: number
  encoder: StreamEncoder
}

export const streamQualitySettings: Record<StreamQuality, Omit<StreamSettings, 'encoder'>> = {
  'low-latency': { bitrate: 8, framerate: 60 },
  sharp: { bitrate: 16, framerate: 30 },
  balanced: { bitrate: 4, framerate: 30 },
  'save-data': { bitrate: 1.5, framerate: 15 }
}

/** H.264 where the browser decodes it, which Firefox leaves to the system it runs on, and single pictures elsewhere. */
export const streamEncoder = async (): Promise<StreamEncoder> => {
  if (typeof VideoDecoder === 'undefined') return 'jpeg'
  try {
    const { supported } = await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01F' })
    return supported ? 'h264enc' : 'jpeg'
  } catch {
    return 'jpeg'
  }
}
