export type FormatDurationOptions = {
  /** Round values under a second to a whole millisecond. Defaults to true. */
  roundMilliseconds?: boolean
  /** From this many milliseconds up, seconds drop their decimal: "12 s" instead of "12.0 s". */
  wholeSecondsFrom?: number
  /** From this many milliseconds up, the value reads in whole minutes: "3 min". */
  minutesFrom?: number
  /** Leave out the space between the number and its unit: "250ms", "1.5s". */
  compact?: boolean
}

/**
 * A short duration such as "250 ms" or "1.5 s": milliseconds under a second, then seconds with one decimal.
 * The options keep each screen's established rounding.
 */
export const formatDuration = (
  milliseconds: number,
  { roundMilliseconds = true, wholeSecondsFrom, minutesFrom, compact = false }: FormatDurationOptions = {}
) => {
  const space = compact ? '' : ' '
  if (milliseconds < 1000) return `${roundMilliseconds ? Math.round(milliseconds) : milliseconds}${space}ms`
  if (minutesFrom === undefined || milliseconds < minutesFrom) {
    const digits = wholeSecondsFrom === undefined || milliseconds < wholeSecondsFrom ? 1 : 0
    return `${(milliseconds / 1000).toFixed(digits)}${space}s`
  }
  return `${Math.round(milliseconds / 60_000)}${space}min`
}

const uptimeUnits: [unit: string, seconds: number][] = [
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
  for (const [unit, size] of uptimeUnits) {
    const value = Math.floor(remaining / size)
    remaining -= value * size
    if (value > 0 || (parts.length === 0 && unit === 's')) parts.push(`${value}${unit}`)
    if (parts.length === 2) break
  }
  return parts.join(' ')
}
