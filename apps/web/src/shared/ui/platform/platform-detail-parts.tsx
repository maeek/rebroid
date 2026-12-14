import { formatDateLocale } from '@/lib/format'

export const formatPlatformDate = (value: string | null | undefined) => {
  if (!value) {
    return 'unknown'
  }

  return formatDateLocale(value)
}

export const formatPlatformBytes = (bytes: number) => {
  if (!bytes) {
    return '0 B'
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(2)} ${units[index]}`
}

export const formatByteRate = (bytesPerSecond: number) => `${formatPlatformBytes(Math.round(bytesPerSecond))}/s`

const durationUnits: [unit: string, seconds: number][] = [
  ['d', 86_400],
  ['h', 3_600],
  ['m', 60],
  ['s', 1]
]

/**
 * Two most significant units, such as "2h 14m" or "3d 4h". At minute resolution, for a clock that only ticks each
 * minute, seconds are dropped and anything shorter reads "<1m".
 */
export const formatUptime = (milliseconds: number, resolution: 'seconds' | 'minutes' = 'seconds'): string => {
  if (resolution === 'minutes') {
    if (milliseconds < 60_000) return '<1m'
    return formatUptime(Math.floor(milliseconds / 60_000) * 60_000)
  }
  let remaining = Math.max(0, Math.floor(milliseconds / 1000))
  const parts: string[] = []
  for (const [unit, size] of durationUnits) {
    const value = Math.floor(remaining / size)
    remaining -= value * size
    if (value > 0 || (parts.length === 0 && unit === 's')) parts.push(`${value}${unit}`)
    if (parts.length === 2) break
  }
  return parts.join(' ')
}
