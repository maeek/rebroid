import { sourceLocale, type Locale } from '@/i18n/locales'

const relativeFormats = new Map<Locale, Intl.RelativeTimeFormat>()

const relativeFormat = (locale: Locale) => {
  let format = relativeFormats.get(locale)
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
    relativeFormats.set(locale, format)
  }
  return format
}

const steps: [limitSeconds: number, unit: Intl.RelativeTimeFormatUnit, seconds: number][] = [
  [3600, 'minute', 60],
  [86400, 'hour', 3600],
  [86400 * 30, 'day', 86400],
  [86400 * 365, 'month', 86400 * 30],
  [Infinity, 'year', 86400 * 365]
]

/**
 * "now", "5 min. ago", "3 days ago", "in 2 hr." in `locale` – for times shown next to their absolute value on hover.
 * Components use `useFormatters().relativeTime`.
 */
export const formatRelativeTime = (value: Date | string | number, now: number, locale: Locale = sourceLocale) => {
  const time = (value instanceof Date ? value : new Date(value)).getTime()
  if (Number.isNaN(time)) return undefined
  const seconds = Math.round((time - now) / 1000)
  const distance = Math.abs(seconds)
  if (distance < 45) return relativeFormat(locale).format(0, 'second')
  const [, unit, size] = steps.find(([limit]) => distance < limit) ?? steps[steps.length - 1]
  return relativeFormat(locale).format(Math.round(seconds / size), unit)
}
