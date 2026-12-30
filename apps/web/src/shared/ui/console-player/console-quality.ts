import { updatesPerSecondOf } from '@rebroid/rfb/update-rate'

/**
 * How the console spends its connection, named as on Android. A browser that decodes H.264 gets video from Rebroid's
 * end, and exact pixels once the picture rests. Without video QEMU sends every picture without loss, and a preset only
 * changes how hard it is packed and how often it comes.
 */
export const consoleQualities = ['low-latency', 'balanced', 'bandwidth-saver', 'exact'] as const
export type ConsoleQuality = (typeof consoleQualities)[number]

export const defaultConsoleQuality: ConsoleQuality = 'low-latency'

type QualitySettings = {
  /** From 0 to 9. Above 6 the host works several times longer for a percent or two. */
  compressionLevel: number
  /** From 0 to 9, how good the video looks while the picture changes. At 9 there is no video. */
  qualityLevel: number
  /**
   * The most pictures a second without video, or null for as many as the machine draws. The compression level tells
   * Rebroid's end, which keeps to it wherever it sends the pictures by itself.
   */
  updatesPerSecond: number | null
}

const settingsOf = (compressionLevel: number, qualityLevel: number): QualitySettings => ({
  compressionLevel,
  qualityLevel,
  updatesPerSecond: updatesPerSecondOf(compressionLevel)
})

export const consoleQualitySettings: Record<ConsoleQuality, QualitySettings> = {
  'low-latency': settingsOf(1, 7),
  balanced: settingsOf(4, 5),
  'bandwidth-saver': settingsOf(6, 3),
  exact: settingsOf(1, 9)
}
