'use client'

import { useMemo } from 'react'
import { useFormatter, useLocale } from 'next-intl'
import { createFormatters } from './formatters'

/** The shared display formatters (bytes, durations, relative times, dates) in the active language and time zone. */
export const useFormatters = () => {
  const locale = useLocale()
  const format = useFormatter()
  return useMemo(() => createFormatters(locale, format), [locale, format])
}
