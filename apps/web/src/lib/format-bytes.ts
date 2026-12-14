import { formatDisplayNumber } from './format'

const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const

const gibibyte = 1024 ** 3
const mebibyte = 1024 ** 2

export type FormatBytesPrecision = 'fixed' | 'compact'

/**
 * Formats a byte count with binary units.
 *
 * `fixed` (default) always prints two decimals: "18.00 GB", "512.00 B".
 * `compact` prints one decimal below 10 and whole numbers above, without a trailing ".0": "6.4 GB", "18 GB", "512 B".
 */
export const formatBytes = (bytes: number, { precision = 'fixed' }: { precision?: FormatBytesPrecision } = {}) => {
  if (!bytes || (precision === 'compact' && bytes < 0)) {
    return '0 B'
  }

  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), byteUnits.length - 1)
  const value = bytes / 1024 ** unitIndex
  if (precision === 'fixed') return `${value.toFixed(2)} ${byteUnits[unitIndex]}`

  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return `${rounded} ${byteUnits[unitIndex]}`
}

/** A transfer rate such as "2.00 KB/s", from bytes per second. */
export const formatByteRate = (bytesPerSecond: number) => `${formatBytes(Math.round(bytesPerSecond))}/s`

/** Always in gigabytes with one decimal, such as "0.5 GB" or "20.0 GB". */
export const formatGigabytes = (bytes: number) => `${(bytes / gibibyte).toFixed(1)} GB`

/** Memory in GiB from one gibibyte up and MiB below, with at most two decimals: "16 GiB", "512 MiB". */
export const formatMemorySize = (bytes: number) => {
  const inGiB = bytes >= gibibyte
  const amount = Number((bytes / (inGiB ? gibibyte : mebibyte)).toFixed(2))
  return `${formatDisplayNumber(amount)} ${inGiB ? 'GiB' : 'MiB'}`
}
