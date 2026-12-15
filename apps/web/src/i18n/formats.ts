import type { Formats } from 'next-intl'

/** Named formats shared by the server and client formatters, such as `format.dateTime(date, 'short')`. */
export const formats = {
  dateTime: {
    short: { dateStyle: 'medium', timeStyle: 'short' },
    exact: {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    },
    time: { hour: '2-digit', minute: '2-digit' }
  },
  number: {
    integer: { maximumFractionDigits: 0 },
    compact: { notation: 'compact', maximumFractionDigits: 1 },
    percent: { style: 'percent', maximumFractionDigits: 0 }
  }
} satisfies Formats
