import { updatesPerSecondOf } from '@rebroid/rfb/update-rate'

/**
 * How the console spends its connection, named as on Android. QEMU sends every picture without loss and ignores the
 * quality level of a client, so what a preset can change is how hard the picture is packed and how often it comes.
 */
export const consoleQualities = ['low-latency', 'balanced', 'bandwidth-saver'] as const
export type ConsoleQuality = (typeof consoleQualities)[number]

export const defaultConsoleQuality: ConsoleQuality = 'low-latency'

type QualitySettings = {
  /** From 0 to 9. Above 6 the host works several times longer for a percent or two. */
  compressionLevel: number
  /**
   * The most pictures a second, or null for as many as the machine draws. The compression level tells Rebroid's end,
   * which keeps to it wherever it sends the pictures by itself.
   */
  updatesPerSecond: number | null
}

const settingsOf = (compressionLevel: number): QualitySettings => ({
  compressionLevel,
  updatesPerSecond: updatesPerSecondOf(compressionLevel)
})

export const consoleQualitySettings: Record<ConsoleQuality, QualitySettings> = {
  'low-latency': settingsOf(1),
  balanced: settingsOf(4),
  'bandwidth-saver': settingsOf(6)
}
