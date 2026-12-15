import { isSupportedLocale, sourceLocale, type Locale } from '@/i18n/locales'
import { formatDisplayNumber } from './format'
import {
  formatByteRate,
  formatBytes,
  formatGigabytes,
  formatMemorySize,
  type FormatBytesPrecision
} from './format-bytes'
import { formatDuration, formatUptime, type FormatDurationOptions } from './format-duration'
import { formatRelativeTime } from './relative-time'
import type { createFormatter } from 'next-intl'

type IntlFormatter = ReturnType<typeof createFormatter>
type DateInput = Date | string | number

const toValidDate = (value: DateInput | null | undefined) => {
  if (value === null || value === undefined || value === '') return undefined
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

/**
 * The shared display formatters bound to the active language and time zone. Use `useFormatters()` in Client
 * Components and `getFormatters()` from `@/lib/formatters.server` in Server Components.
 */
export const createFormatters = (activeLocale: string, format: IntlFormatter) => {
  const locale: Locale = isSupportedLocale(activeLocale) ? activeLocale : sourceLocale
  return {
    locale,
    /** "1.50 KB"; `compact` drops trailing zeros: "6.4 GB". */
    bytes: (bytes: number, options: { precision?: FormatBytesPrecision } = {}) =>
      formatBytes(bytes, { ...options, locale }),
    /** "2.00 KB/s" from bytes per second. */
    byteRate: (bytesPerSecond: number) => formatByteRate(bytesPerSecond, locale),
    /** "20.0 GB". */
    gigabytes: (bytes: number) => formatGigabytes(bytes, locale),
    /** "16 GiB", "512 MiB". */
    memorySize: (bytes: number) => formatMemorySize(bytes, locale),
    /** "250 ms", "1.5 s", "3 min". */
    duration: (milliseconds: number, options: Omit<FormatDurationOptions, 'locale'> = {}) =>
      formatDuration(milliseconds, { ...options, locale }),
    /** "2h 14m", "3d 4h". */
    uptime: (milliseconds: number, resolution: 'seconds' | 'minutes' = 'seconds') =>
      formatUptime(milliseconds, resolution, locale),
    /** "now", "5 min. ago", "in 2 hr."; undefined for an invalid date. */
    relativeTime: (value: DateInput, now: number) => formatRelativeTime(value, now, locale),
    /** "12,040". */
    number: (value: number) => formatDisplayNumber(value, locale),
    /** Date and time to the second in the active time zone; a missing or invalid value reads as `fallback`. */
    dateTime: (value: DateInput | null | undefined, fallback = '—') => {
      const date = toValidDate(value)
      return date ? format.dateTime(date, 'exact') : fallback
    },
    /** Hours and minutes in the active time zone, such as "14:05" or "02:05 PM". */
    clockTime: (value: Date | number) => format.dateTime(value, 'time')
  }
}

export type Formatters = ReturnType<typeof createFormatters>
