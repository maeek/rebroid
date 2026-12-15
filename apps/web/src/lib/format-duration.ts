import { sourceLocale, type Locale } from '@/i18n/locales'

export type FormatDurationOptions = {
  /** Round values under a second to a whole millisecond. Defaults to true. */
  roundMilliseconds?: boolean
  /** From this many milliseconds up, seconds drop their decimal: "12 s" instead of "12.0 s". */
  wholeSecondsFrom?: number
  /** From this many milliseconds up, the value reads in whole minutes: "3 min". */
  minutesFrom?: number
  /** Leave out the space between the number and its unit: "250ms", "1.5s". */
  compact?: boolean
  /** The language for the decimal mark. Defaults to English. */
  locale?: Locale
}

/**
 * A short duration such as "250 ms" or "1.5 s": milliseconds under a second, then seconds with one decimal.
 * The options keep each screen's established rounding.
 */
export const formatDuration = (
  milliseconds: number,
  {
    roundMilliseconds = true,
    wholeSecondsFrom,
    minutesFrom,
    compact = false,
    locale = sourceLocale
  }: FormatDurationOptions = {}
) => {
  const space = compact ? '' : ' '
  const number = (value: number, digits?: number) =>
    new Intl.NumberFormat(locale, {
      useGrouping: false,
      minimumFractionDigits: digits ?? 0,
      maximumFractionDigits: digits ?? 20
    }).format(value)
  if (milliseconds < 1000) {
    return `${number(roundMilliseconds ? Math.round(milliseconds) : milliseconds)}${space}ms`
  }
  if (minutesFrom === undefined || milliseconds < minutesFrom) {
    const digits = wholeSecondsFrom === undefined || milliseconds < wholeSecondsFrom ? 1 : 0
    // Truncate the way `toFixed` rounds, then let the locale write the decimal mark.
    return `${number(Number((milliseconds / 1000).toFixed(digits)), digits)}${space}s`
  }
  return `${number(Math.round(milliseconds / 60_000))}${space}min`
}

const uptimeUnits: [unit: 'days' | 'hours' | 'minutes' | 'seconds', seconds: number][] = [
  ['days', 86_400],
  ['hours', 3_600],
  ['minutes', 60],
  ['seconds', 1]
]

type DurationParts = Partial<Record<(typeof uptimeUnits)[number][0], number>>

// `Intl.DurationFormat` is newer than the TypeScript DOM library; every supported browser and Node 26 ship it.
type DurationFormat = { format: (duration: DurationParts) => string }
type DurationFormatConstructor = new (
  locale: string,
  options: { style: 'narrow'; secondsDisplay?: 'always' | 'auto' }
) => DurationFormat

const durationFormats = new Map<string, DurationFormat>()

/** `parts` in the locale's narrow style. An all-zero duration still reads as zero seconds. */
const narrowDuration = (locale: Locale, parts: DurationParts) => {
  const secondsDisplay = Object.values(parts).some(value => value > 0) ? 'auto' : 'always'
  const key = `${locale}:${secondsDisplay}`
  let format = durationFormats.get(key)
  if (!format) {
    const DurationFormat = (Intl as unknown as { DurationFormat: DurationFormatConstructor }).DurationFormat
    format = new DurationFormat(locale, { style: 'narrow', secondsDisplay })
    durationFormats.set(key, format)
  }
  return format.format(parts)
}

/**
 * Two most significant units in the locale's narrow style, such as "2h 14m" or "3d 4h" ("2 h i 14 min" in Polish). At
 * minute resolution, for a clock that only ticks each minute, seconds are dropped and anything shorter reads "<1m".
 */
export const formatUptime = (
  milliseconds: number,
  resolution: 'seconds' | 'minutes' = 'seconds',
  locale: Locale = sourceLocale
): string => {
  if (resolution === 'minutes') {
    if (milliseconds < 60_000) return `<${narrowDuration(locale, { minutes: 1 })}`
    return formatUptime(Math.floor(milliseconds / 60_000) * 60_000, 'seconds', locale)
  }
  let remaining = Math.max(0, Math.floor(milliseconds / 1000))
  const parts: DurationParts = {}
  let count = 0
  for (const [unit, size] of uptimeUnits) {
    const value = Math.floor(remaining / size)
    remaining -= value * size
    if (value > 0) {
      parts[unit] = value
      count += 1
    }
    if (count === 2) break
  }
  return narrowDuration(locale, count === 0 ? { seconds: 0 } : parts)
}
