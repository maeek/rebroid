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

/** The date and time in the reader's locale; a missing or invalid value reads as `fallback`. */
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

/** Hours and minutes in the reader's locale, such as "14:05" or "02:05 PM". */
export const formatClockTime = (value: Date | number) => {
  clockTimeFormat ??= new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
  return clockTimeFormat.format(value)
}

const displayNumberFormat = new Intl.NumberFormat('en-US')

export const formatDisplayNumber = (value: number) => displayNumberFormat.format(value)
