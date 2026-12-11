const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const

export type FormatBytesPrecision = 'fixed' | 'compact'

/**
 * Formats a byte count with binary units.
 *
 * `fixed` (default) always prints two decimals: "18.00 GB", "512.00 B".
 * `compact` prints one decimal below 10 and whole numbers above, without a trailing ".0": "6.4 GB", "18 GB", "512 B".
 */
export const formatBytes = (bytes: number, { precision = 'fixed' }: { precision?: FormatBytesPrecision } = {}) => {
  if (bytes === 0 || (precision === 'compact' && bytes < 0)) {
    return '0 B'
  }

  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), byteUnits.length - 1)
  const value = bytes / 1024 ** unitIndex
  if (precision === 'fixed') return `${value.toFixed(2)} ${byteUnits[unitIndex]}`

  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return `${rounded} ${byteUnits[unitIndex]}`
}
