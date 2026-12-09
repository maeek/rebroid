const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' })

const steps: [limitSeconds: number, unit: Intl.RelativeTimeFormatUnit, seconds: number][] = [
  [3600, 'minute', 60],
  [86400, 'hour', 3600],
  [86400 * 30, 'day', 86400],
  [86400 * 365, 'month', 86400 * 30],
  [Infinity, 'year', 86400 * 365]
]

/** "just now", "5 min. ago", "3 days ago", "in 2 hr." – for times shown next to their absolute value on hover. */
export const formatRelativeTime = (value: Date | string | number, now: number) => {
  const time = (value instanceof Date ? value : new Date(value)).getTime()
  if (Number.isNaN(time)) return undefined
  const seconds = Math.round((time - now) / 1000)
  const distance = Math.abs(seconds)
  if (distance < 45) return 'just now'
  const [, unit, size] = steps.find(([limit]) => distance < limit) ?? steps[steps.length - 1]
  return relativeFormat.format(Math.round(seconds / size), unit)
}
