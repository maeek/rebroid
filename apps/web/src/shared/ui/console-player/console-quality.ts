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
  /** The most pictures a second, or null for as many as the machine draws. */
  updatesPerSecond: number | null
}

export const consoleQualitySettings: Record<ConsoleQuality, QualitySettings> = {
  'low-latency': { compressionLevel: 1, updatesPerSecond: null },
  balanced: { compressionLevel: 4, updatesPerSecond: 20 },
  'bandwidth-saver': { compressionLevel: 6, updatesPerSecond: 8 }
}
