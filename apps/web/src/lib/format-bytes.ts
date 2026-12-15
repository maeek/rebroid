import { sourceLocale, type Locale } from '@/i18n/locales'
import { formatDisplayNumber } from './format'

const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const

const gibibyte = 1024 ** 3
const mebibyte = 1024 ** 2

export type FormatBytesPrecision = 'fixed' | 'compact'

export type FormatBytesOptions = { precision?: FormatBytesPrecision; locale?: Locale }

/** Digits without grouping, so sizes keep their established "1024.00 TB" shape, with the locale's decimal mark. */
const decimal = (value: number, locale: Locale, fractionDigits: { min: number; max: number }) =>
  new Intl.NumberFormat(locale, {
    useGrouping: false,
    minimumFractionDigits: fractionDigits.min,
    maximumFractionDigits: fractionDigits.max
  }).format(value)

/**
 * Formats a byte count with binary units. Units stay as written; the number follows `locale`.
 *
 * `fixed` (default) always prints two decimals: "18.00 GB", "512.00 B".
 * `compact` prints one decimal below 10 and whole numbers above, without a trailing ".0": "6.4 GB", "18 GB", "512 B".
 */
export const formatBytes = (
  bytes: number,
  { precision = 'fixed', locale = sourceLocale }: FormatBytesOptions = {}
) => {
  if (!bytes || (precision === 'compact' && bytes < 0)) {
    return '0 B'
  }

  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), byteUnits.length - 1)
  const value = bytes / 1024 ** unitIndex
  if (precision === 'fixed') return `${decimal(value, locale, { min: 2, max: 2 })} ${byteUnits[unitIndex]}`

  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return `${decimal(rounded, locale, { min: 0, max: 1 })} ${byteUnits[unitIndex]}`
}

/** A transfer rate such as "2.00 KB/s", from bytes per second. */
export const formatByteRate = (bytesPerSecond: number, locale: Locale = sourceLocale) =>
  `${formatBytes(Math.round(bytesPerSecond), { locale })}/s`

/** Always in gigabytes with one decimal, such as "0.5 GB" or "20.0 GB". */
export const formatGigabytes = (bytes: number, locale: Locale = sourceLocale) =>
  `${decimal(bytes / gibibyte, locale, { min: 1, max: 1 })} GB`

/** Memory in GiB from one gibibyte up and MiB below, with at most two decimals: "16 GiB", "512 MiB". */
export const formatMemorySize = (bytes: number, locale: Locale = sourceLocale) => {
  const inGiB = bytes >= gibibyte
  const amount = Number((bytes / (inGiB ? gibibyte : mebibyte)).toFixed(2))
  return `${formatDisplayNumber(amount, locale)} ${inGiB ? 'GiB' : 'MiB'}`
}
