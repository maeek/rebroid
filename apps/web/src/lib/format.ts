import { sourceLocale, type Locale } from '@/i18n/locales'

const isValidDate = (date: Date) => !Number.isNaN(date.getTime())

const toDate = (value: Date | string | number) => (value instanceof Date ? value : new Date(value))

const pad = (value: number) => value.toString().padStart(2, '0')

export const formatUtcDate = (value: Date | string | number, fallback = 'unknown') => {
  const date = toDate(value)
  if (!isValidDate(date)) {
    return fallback
  }

  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export const formatUtcTime = (value: Date | string | number, fallback = 'unknown') => {
  const date = toDate(value)
  if (!isValidDate(date)) {
    return fallback
  }

  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
}

/**
 * The date and time in the browser's locale; a missing or invalid value reads as `fallback`.
 *
 * @deprecated Ignores the UI language and time zone. Use `useFormatters().dateTime`.
 */
export const formatDateLocale = (value: Date | string | number | null | undefined, fallback = 'unknown') => {
  if (value === null || value === undefined) {
    return fallback
  }

  const date = toDate(value)
  if (!isValidDate(date)) {
    return fallback
  }

  return date.toLocaleString()
}

let clockTimeFormat: Intl.DateTimeFormat | undefined

/**
 * Hours and minutes in the browser's locale, such as "14:05" or "02:05 PM".
 *
 * @deprecated Ignores the UI language and time zone. Use `useFormatters().clockTime`.
 */
export const formatClockTime = (value: Date | number) => {
  clockTimeFormat ??= new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
  return clockTimeFormat.format(value)
}

const displayNumberFormats = new Map<Locale, Intl.NumberFormat>()

/** A number grouped the reader's way: "1,536" in English, "15 360" in Polish. Components use `useFormatters().number`. */
export const formatDisplayNumber = (value: number, locale: Locale = sourceLocale) => {
  let format = displayNumberFormats.get(locale)
  if (!format) {
    format = new Intl.NumberFormat(locale)
    displayNumberFormats.set(locale, format)
  }
  return format.format(value)
}
