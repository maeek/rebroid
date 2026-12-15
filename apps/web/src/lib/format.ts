import { sourceLocale, type Locale } from '@/i18n/locales'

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
